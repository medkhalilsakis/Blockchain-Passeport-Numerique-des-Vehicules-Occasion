import { getDatabase } from '../database/connection.js';
import { HttpError } from '../middleware/errorHandler.js';
import { findRegistryEvent, getRegistryAdmin } from './registryService.js';

const fields = 'vehicle_id AS vehicleId, brand, model, year, additional_info AS additionalInfo, transaction_hash AS transactionHash';
const maintenanceFields = `CAST(mileage AS TEXT) AS mileage, garage_wallet AS garageWallet,
  maintenance_type AS maintenanceType, details_hash AS detailsHash, transaction_hash AS transactionHash,
  log_index AS logIndex, block_timestamp AS blockTimestamp`;
const source = 'Copie des événements blockchain indexés dans SQLite.';

export async function createVehicle({ vehicleId, brand, model, year, additionalInfo, transactionHash }, admin) {
  const event = await findRegistryEvent(transactionHash, vehicleId, ['VehicleRegistered']);
  if (event.args.registeredBy !== admin) throw new HttpError(422, 'Administrateur de l’événement incorrect.');

  const vehicle = getDatabase().prepare(`
    INSERT INTO VEHICLES (vehicle_id, brand, model, year, additional_info, transaction_hash) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(vehicle_id) DO NOTHING RETURNING ${fields}
  `).get(vehicleId, brand, model, year, additionalInfo || null, transactionHash);
  if (!vehicle) throw new HttpError(409, 'Véhicule déjà enregistré.');
  return vehicle;
}

export function getVehicle(vehicleId) {
  const vehicle = getDatabase().prepare(`SELECT ${fields} FROM VEHICLES WHERE vehicle_id = ?`).get(vehicleId);
  if (!vehicle) throw new HttpError(404, 'Véhicule introuvable.');
  return vehicle;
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
    SELECT vehicle_id AS vehicleId, description, document_id AS documentId, ${maintenanceFields}
    FROM MAINTENANCE_RECORDS WHERE garage_wallet = ?
  `, garageWallet);
  return { garageWallet, source, records };
}
