import { checkConnection } from '../services/contractService.js';
import { registrationOwner } from '../services/ownerIdentity.js';
import { confirmReservation, lookupVehicle, publicVehicle, reserveVehicle } from '../services/vehicleReservation.js';
import { z } from 'zod';
import { createVehicle, getGarageMaintenance, getVehicle, getMaintenance } from '../services/vehicleService.js';
import { HttpError } from '../middleware/errorHandler.js';
import { hash, vehicleId, vehicleMetadata, vehicleNotes, walletAddress } from '../utils/validation.js';

const registration = vehicleMetadata.extend({ vehicleId, transactionHash: hash, additionalInfo: vehicleNotes });
const vehicleParams = z.object({ vehicleId });
const garageQuery = z.object({ garageWallet: walletAddress });

export async function registerVehicle(req, res) {
  const input = registration.parse(req.body);
  res.status(201).json(await createVehicle(input, req.user.address));
}

export function showVehicle(req, res) {
  const { vehicleId } = vehicleParams.parse(req.params);
  res.json(getVehicle(vehicleId));
}

export async function showMaintenance(req, res) {
  const { vehicleId } = vehicleParams.parse(req.params);
  res.vary('Authorization').set('Cache-Control', 'private, no-store');
  res.json(await getMaintenance(vehicleId, req.user?.walletAddress));
}

export async function showGarageMaintenance(req, res) {
  const { garageWallet } = garageQuery.parse(req.query);
  const address = req.user.walletAddress;
  if (garageWallet !== address) throw new HttpError(403, 'Accès réservé aux interventions de votre garage.');
  res.set('Cache-Control', 'no-store').json(await getGarageMaintenance(address));
}

export async function reserve(req, res) {
  const input = registration.omit({ vehicleId: true, transactionHash: true })
    .extend({ registrationNumber: z.string().max(64), owner: registrationOwner, resumeMatching: z.boolean().optional() }).parse(req.body);
  const key = z.uuid().optional().parse(req.get('Idempotency-Key'));
  if ((await checkConnection()).registryVersion !== 7) throw new HttpError(409,'Activez le registre v7 pour inscrire un véhicule avec rattachement direct du propriétaire.');
  res.status(201).set('Cache-Control', 'no-store').json(reserveVehicle(input, key));
}

export async function confirm(req, res) {
  const id = z.uuid().parse(req.params.reservationId);
  const { transactionHash } = z.strictObject({ transactionHash: hash }).parse(req.body);
  res.set('Cache-Control', 'no-store').json(await confirmReservation(id, transactionHash, req.user.address));
}

export async function lookup(req, res) {
  const { registrationNumber } = z.strictObject({ registrationNumber: z.string().max(64) }).parse(req.query);
  res.json(await lookupVehicle(registrationNumber));
}

export async function publicPassport(req, res) {
  res.set('Cache-Control', 'no-store').json(await publicVehicle(z.uuid().parse(req.params.publicId)));
}
