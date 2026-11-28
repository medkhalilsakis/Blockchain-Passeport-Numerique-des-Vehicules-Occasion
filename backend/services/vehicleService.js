import { getDatabase } from '../database/connection.js';
import { HttpError } from '../middleware/errorHandler.js';
import { confirmReservation, findVehicleByPlate } from './vehicleReservation.js';
import { lookupHash } from './plateCrypto.js';
import { getRegistryAdmin } from './registryService.js';

const fields = 'public_id, status, vehicle_id AS vehicleId, brand, model, year, additional_info AS additionalInfo, transaction_hash AS transactionHash';
const maintenanceFields = `CAST(mileage AS TEXT) AS mileage, garage_wallet AS garageWallet,
  maintenance_type AS maintenanceType, details_hash AS detailsHash, transaction_hash AS transactionHash,
  log_index AS logIndex, block_timestamp AS blockTimestamp`;
const source = 'Copie des événements blockchain indexés dans SQLite.';

export async function createVehicle({ vehicleId, brand, model, year, additionalInfo, transactionHash }, admin) {
  const row = getDatabase().prepare('SELECT * FROM VEHICLES WHERE vehicle_id=?').get(vehicleId);
  if (!row?.reservation_id || row.brand !== brand || row.model !== model || row.year !== year || row.additional_info !== (additionalInfo || null)) {
    throw new HttpError(409, 'Réservez d’abord la matricule de ce véhicule.');
  }
  await confirmReservation(row.reservation_id, transactionHash, admin);
  return getVehicle(vehicleId);
}

export function getVehicle(vehicleId) {
  const vehicle = getDatabase().prepare(`SELECT ${fields} FROM VEHICLES WHERE vehicle_id = ? AND status != 'pending' AND archived_at IS NULL`).get(vehicleId);
  if (!vehicle) throw new HttpError(404, 'Véhicule introuvable.');
  return vehicle;
}

export async function listAdminVehicles(query, requestedPage) {
  const db = getDatabase();
  const pageSize = 20;
  let filter = "WHERE status != 'pending' AND archived_at IS NULL";
  const params = [];

  if (/^0x[0-9a-f]{64}$/i.test(query)) {
    filter += ' AND vehicle_id = ? COLLATE NOCASE';
    params.push(query);
  } else if (/^0x[0-9a-f]{40}$/i.test(query)) {
    filter += ' AND vehicle_id IN (SELECT vehicle_id FROM MAINTENANCE_RECORDS WHERE garage_wallet = ? COLLATE NOCASE)';
    params.push(query);
  } else if (query) {
    if (/^0x/i.test(query) && query.replace(/[\s-]/g, '').length > 16) {
      throw new HttpError(400, 'Après 0x, saisissez les 64 chiffres hexadécimaux du véhicule ou les 40 chiffres de l’adresse du garage.');
    }
    const vehicle = await findVehicleByPlate(query);
    return { vehicles: vehicle ? [vehicle] : [], page: 1, pages: 1, total: vehicle ? 1 : 0 };
  }

  return db.transaction(() => {
    const total = db.prepare('SELECT COUNT(*) FROM VEHICLES ' + filter).pluck().get(...params);
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(requestedPage, pages);
    const vehicles = db.prepare(`SELECT public_id, vehicle_id AS vehicleId, brand, model, year, status
      FROM VEHICLES ${filter} ORDER BY created_at DESC, vehicle_id LIMIT ? OFFSET ?`)
      .all(...params, pageSize, (page - 1) * pageSize);
    return { vehicles, page, pages, total };
  })();
}

// La matricule n'est pas récupérable depuis son HMAC. Comparer les fragments possibles
// évite qu'une correction de marque ou modèle la publie dans la fiche.
function containsStoredPlate(text, digest) {
  const compact = text.toUpperCase().replace(/[\s-]/g, '');
  if (compact.length < 5) return lookupHash(compact) === digest;
  for (const word of compact.match(/[A-Z0-9]{5,}/g) ?? []) {
    for (let start = 0; start <= word.length - 5; start++) {
      for (let size = 5; size <= Math.min(16, word.length - start); size++) {
        if (lookupHash(word.slice(start, start + size)) === digest) return true;
      }
    }
  }
  return false;
}

export function updateVehicleMetadata(publicId, changes) {
  const db = getDatabase();
  db.transaction(() => {
    const row = db.prepare("SELECT registration_lookup_hash FROM VEHICLES WHERE public_id=? AND status!='pending' AND archived_at IS NULL").get(publicId);
    if (!row) throw new HttpError(404, 'Fiche véhicule introuvable.');
    if (row.registration_lookup_hash && [changes.brand, changes.model].some(text => text && containsStoredPlate(text, row.registration_lookup_hash))) {
      throw new HttpError(400, 'Retirez la matricule des métadonnées publiques.');
    }
    db.prepare(`UPDATE VEHICLES SET brand=COALESCE(?, brand), model=COALESCE(?, model), year=COALESCE(?, year)
      WHERE public_id=?`).run(changes.brand ?? null, changes.model ?? null, changes.year ?? null, publicId);
  }).immediate();
}

export function archiveVehicle(publicId) {
  const saved = getDatabase().prepare(`UPDATE VEHICLES SET archived_at=COALESCE(archived_at, CURRENT_TIMESTAMP)
    WHERE public_id=? AND status!='pending'`).run(publicId);
  if (!saved.changes) throw new HttpError(404, 'Fiche véhicule introuvable.');
}

function readMaintenanceRows(sql, value) {
  const records = getDatabase().prepare(`${sql} ORDER BY block_timestamp, log_index, id`).all(value);
  for (const record of records) {
    const mileage = BigInt(record.mileage);
    record.mileage = mileage <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(mileage) : mileage.toString();
  }
  return records;
}

export async function getMaintenance(vehicleId, viewer) {
  if (!getDatabase().prepare('SELECT 1 FROM REGISTRY_VEHICLES WHERE vehicle_id = ?').get(vehicleId)) {
    throw new HttpError(404, 'Véhicule introuvable.');
  }
  const records = readMaintenanceRows(`SELECT ${maintenanceFields} FROM MAINTENANCE_RECORDS WHERE vehicle_id = ?`, vehicleId);
  if (viewer && records.length) {
    const isAdmin = viewer === await getRegistryAdmin();
    const supplements = getDatabase().prepare(`
      SELECT r.transaction_hash AS tx, r.log_index AS idx,
        COALESCE(r.description, d.maintenance_description) AS description, d.id AS documentId
      FROM MAINTENANCE_RECORDS r LEFT JOIN DOCUMENTS d ON d.vehicle_id = r.vehicle_id
        AND d.document_hash = r.details_hash COLLATE NOCASE AND d.uploader_wallet = r.garage_wallet
        AND d.status = 'confirmed'
      WHERE r.vehicle_id = ? AND (? OR r.garage_wallet = ?)
    `).all(vehicleId, Number(isAdmin), viewer);
    const byEvent = new Map(supplements.map(row => [`${row.tx}/${row.idx}`, row]));
    for (const record of records) {
      const extra = byEvent.get(`${record.transactionHash}/${record.logIndex}`);
      if (extra) {
        record.documentId = extra.documentId;
        record.description = extra.description;
      }
    }
  }
  return { vehicleId, source, records };
}

export function getGarageMaintenance(garageWallet) {
  const records = readMaintenanceRows(`
    SELECT (SELECT public_id FROM VEHICLES v WHERE v.vehicle_id=MAINTENANCE_RECORDS.vehicle_id) AS public_id, vehicle_id AS vehicleId, description, document_id AS documentId, ${maintenanceFields}
    FROM MAINTENANCE_RECORDS WHERE garage_wallet = ?
  `, garageWallet);
  return { garageWallet, source, records };
}
