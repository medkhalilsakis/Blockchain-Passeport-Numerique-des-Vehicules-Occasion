import { getDatabase } from '../database/connection.js';
import { HttpError } from '../middleware/errorHandler.js';
import { findRegistryEvent } from './registryService.js';

const fields = 'vehicle_id AS vehicleId, brand, model, year, transaction_hash AS transactionHash';

export async function createVehicle({ vehicleId, brand, model, year, transactionHash }, admin) {
  const event = await findRegistryEvent(transactionHash, vehicleId, ['VehicleRegistered']);
  if (event.args.registeredBy !== admin) throw new HttpError(422, 'Administrateur de l’événement incorrect.');

  const vehicle = getDatabase().prepare(`
    INSERT INTO VEHICLES (vehicle_id, brand, model, year, transaction_hash) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(vehicle_id) DO NOTHING RETURNING ${fields}
  `).get(vehicleId, brand, model, year, transactionHash);
  if (!vehicle) throw new HttpError(409, 'Véhicule déjà enregistré.');
  return vehicle;
}

export function getVehicle(vehicleId) {
  const vehicle = getDatabase().prepare(`SELECT ${fields} FROM VEHICLES WHERE vehicle_id = ?`).get(vehicleId);
  if (!vehicle) throw new HttpError(404, 'Véhicule introuvable.');
  return vehicle;
}

export function getMaintenance(vehicleId) {
  getVehicle(vehicleId);
  const records = getDatabase().prepare(`
    SELECT mileage, garage_wallet AS garageWallet, maintenance_type AS maintenanceType,
           details_hash AS detailsHash, transaction_hash AS transactionHash,
           log_index AS logIndex, block_timestamp AS blockTimestamp
    FROM MAINTENANCE_RECORDS WHERE vehicle_id = ?
    ORDER BY block_timestamp, log_index, id
  `).all(vehicleId);
  return { vehicleId, source: 'Copie des événements blockchain indexés dans SQLite.', records };
}
