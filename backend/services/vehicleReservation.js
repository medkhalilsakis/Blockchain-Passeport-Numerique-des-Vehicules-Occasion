import { randomBytes, randomUUID } from 'node:crypto';
import { getAddress, hexlify } from 'ethers';
import { registryAddress } from '../config/ethereum.js';
import { getDatabase } from '../database/connection.js';
import { HttpError } from '../middleware/errorHandler.js';
import { getVehicleInfo, registrationProof } from './contractService.js';
import { decryptSalt, encryptSalt, generatePlateSalt, lookupHash, plateCommitment } from './plateCrypto.js';
import { storeOwnerProfile } from './ownerProfiles.js';
import { normalizeRegistrationNumber } from '../../shared/registrationNumber.mjs';

function normalized(value) {
  try { return normalizeRegistrationNumber(value); }
  catch (error) { throw new HttpError(400, error.message); }
}

function binding(row) {
  return JSON.stringify([row.public_id, row.vehicle_id, row.registration_lookup_hash, row.plate_commitment, row.registry_address]);
}

function reservation(row) {
  return { reservationId: row.reservation_id, vehicleId: row.vehicle_id, plateCommitment: row.plate_commitment,
    expiresAt: row.expires_at, status: row.status };
}

function metadata(row) {
  return { public_id: row.public_id, brand: row.brand, model: row.model, year: row.year, status: row.status };
}

export function reserveVehicle(input, requestId = randomUUID()) {
  const plate = normalized(input.registrationNumber);
  const publicFields = [input.brand, input.model, input.additionalInfo].filter(Boolean);
  const containsPlate = publicFields.some(value => {
    const compact = value.toUpperCase().replace(/[\s-]/g, '');
    return compact === plate || (plate.length >= 5 && compact.includes(plate));
  });
  if (containsPlate) {
    throw new HttpError(400, 'Retirez la matricule des métadonnées publiques.');
  }
  const digest = lookupHash(plate);
  const db = getDatabase();
  const address = getAddress(registryAddress);
  const now = Math.floor(Date.now() / 1000);
  const deadline = now + 30 * 60;
  return db.transaction(() => {
    if (input.ownerProfile) storeOwnerProfile(db, input.ownerProfile);
    const previous = db.prepare('SELECT * FROM VEHICLES WHERE registration_lookup_hash=?').get(digest);
    const owner = db.prepare('SELECT vehicle_id FROM VEHICLES WHERE reservation_id=?').get(requestId);
    if (owner && owner.vehicle_id !== previous?.vehicle_id) throw new HttpError(409, 'Référence de réservation déjà utilisée.');
    if (previous) {
      const same = previous.registry_address === address && previous.brand === input.brand &&
        previous.model === input.model && previous.year === input.year && previous.additional_info === (input.additionalInfo || null);
      if (previous.status !== 'pending' || previous.registry_address !== address) throw new HttpError(409, 'Cette matricule est déjà enregistrée ou réservée.');
      if (previous.expires_at > now) {
        if (same && previous.reservation_id === requestId) return reservation(previous);
        throw new HttpError(409, 'Une réservation existe déjà pour cette matricule.');
      }
      // Réutiliser le même couple identifiant/engagement évite de créer deux véhicules après une signature tardive.
      if (previous.reservation_id === requestId) throw new HttpError(410, 'Réservation expirée. Renouvelez la demande.');
      db.prepare(`UPDATE VEHICLES SET reservation_id=?, expires_at=?, brand=?, model=?, year=?, additional_info=?
        WHERE vehicle_id=?`).run(requestId, deadline, input.brand, input.model, input.year, input.additionalInfo || null, previous.vehicle_id);
      return reservation({ ...previous, reservation_id: requestId, expires_at: deadline });
    }
    const salt = generatePlateSalt();
    const row = { vehicle_id: hexlify(randomBytes(32)), public_id: randomUUID(), registry_address: address,
      registration_lookup_hash: digest, plate_commitment: plateCommitment(plate, salt),
      reservation_id: requestId, expires_at: deadline, status: 'pending' };
    db.prepare(`INSERT INTO VEHICLES(vehicle_id,public_id,registry_address,registration_lookup_hash,plate_commitment,
      reservation_id,expires_at,status,plate_salt,brand,model,year,additional_info) VALUES
      (@vehicle_id,@public_id,@registry_address,@registration_lookup_hash,@plate_commitment,@reservation_id,@expires_at,
       @status,@plate_salt,@brand,@model,@year,@additional_info)`).run({ ...row, plate_salt: encryptSalt(salt, binding(row)),
      brand: input.brand, model: input.model, year: input.year, additional_info: input.additionalInfo || null });
    return reservation(row);
  }).immediate();
}

export async function confirmReservation(reservationId, transactionHash, admin) {
  const db = getDatabase();
  const row = db.prepare('SELECT * FROM VEHICLES WHERE reservation_id=? AND registry_address=? AND archived_at IS NULL').get(reservationId, registryAddress);
  if (!row) throw new HttpError(404, 'Réservation introuvable.');
  const expired = row.expires_at <= Math.floor(Date.now() / 1000);
  let minedAt;
  try {
    minedAt = await registrationProof(transactionHash, row.vehicle_id, row.plate_commitment, admin);
  } catch (error) {
    if (expired && error.status === 422) throw new HttpError(410, 'Réservation expirée sans transaction valide.');
    throw error;
  }
  if (minedAt >= row.expires_at) throw new HttpError(410, 'Transaction postérieure à l’expiration de la réservation.');
  const saved = db.prepare(`UPDATE VEHICLES SET status='confirmed',transaction_hash=?
    WHERE reservation_id=? AND archived_at IS NULL AND (status='pending' OR transaction_hash=?) RETURNING *`).get(transactionHash, reservationId, transactionHash);
  if (!saved) throw new HttpError(409, 'La réservation a changé. Actualisez la fiche.');
  return { ...metadata(saved), vehicleId: saved.vehicle_id, transactionHash: saved.transaction_hash };
}

async function verifyMapped(row, plate) {
  const salt = decryptSalt(row.plate_salt, binding(row));
  const expected = plate === undefined ? row.plate_commitment : plateCommitment(plate, salt);
  if (expected !== row.plate_commitment) throw new HttpError(409, 'La preuve de la matricule est incohérente.');
  let info;
  try { info = await getVehicleInfo(row.vehicle_id, row.registry_address); }
  catch (error) {
    if (error.status === 404) throw new HttpError(409, 'La blockchain ne confirme pas ce passeport.');
    throw error;
  }
  if (!info.exists || info.plateCommitment !== expected) throw new HttpError(409, 'La blockchain ne confirme pas l’association de cette matricule.');
}

export async function findVehicleByPlate(registrationNumber) {
  const plate = normalized(registrationNumber);
  const row = getDatabase().prepare("SELECT * FROM VEHICLES WHERE registration_lookup_hash=? AND status='confirmed' AND archived_at IS NULL").get(lookupHash(plate));
  if (!row) return null;
  await verifyMapped(row, plate);
  return { ...metadata(row), vehicleId: row.vehicle_id };
}

export async function lookupVehicle(registrationNumber) {
  const vehicle = await findVehicleByPlate(registrationNumber);
  if (!vehicle) throw new HttpError(404, 'Aucun véhicule trouvé');
  return metadata(vehicle);
}

export async function publicVehicle(publicId) {
  const row = getDatabase().prepare("SELECT * FROM VEHICLES WHERE public_id=? AND status!='pending' AND archived_at IS NULL").get(publicId);
  if (!row) throw new HttpError(404, 'Aucun véhicule trouvé');
  if (row.status === 'confirmed') await verifyMapped(row);
  else if (row.plate_salt || row.plate_commitment || row.registration_lookup_hash ||
      row.registry_address?.toLowerCase() !== process.env.LEGACY_CONTRACT_ADDRESS?.toLowerCase()) {
    throw new HttpError(409, 'Statut ou registre historique incohérent.');
  }
  return { ...metadata(row), vehicleId: row.vehicle_id, contractAddress: row.registry_address,
    transactionHash: row.transaction_hash };
}
