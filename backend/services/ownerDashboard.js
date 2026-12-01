import { registryAddress } from '../config/ethereum.js';
import { getDatabase } from '../database/connection.js';
import { HttpError } from '../middleware/errorHandler.js';
import { readRegistry } from './contractService.js';
import { unseal } from './ownerIdentity.js';

function confirmedVehicles(wallet) {
  return getDatabase().prepare(`
    SELECT vehicle_id,public_id,brand,model,year,plate_encrypted,plate_commitment
    FROM VEHICLES WHERE COALESCE(owner_wallet, proposed_wallet)=? COLLATE NOCASE AND status='confirmed'
      AND archived_at IS NULL AND plate_commitment IS NOT NULL
    ORDER BY created_at DESC, vehicle_id
  `).all(wallet);
}

function isVerifiedProfile(wallet) {
  return Boolean(getDatabase().prepare("SELECT 1 FROM OWNERS WHERE wallet_address=? AND verification_status='verified'").get(wallet));
}

async function getOwnerVehicles(wallet, rows) {
  if (!rows.length) return [];

  return readRegistry(async (contract, provider) => {
    const at = { blockTag: await provider.getBlockNumber() };
    try {
      if (await contract.registryVersion(at) < 6n) return [];
    } catch (error) {
      if (['BAD_DATA', 'CALL_EXCEPTION'].includes(error.code)) return [];
      throw error;
    }
    const vehicles = [];
    for (const row of rows) {
      const state = await contract.ownershipInfo(row.vehicle_id, at);
      const active = state.owner === wallet;
      if (!active && state.pendingOwner !== wallet) continue;
      const info = await contract.getVehicleInfo(row.vehicle_id, at);
      if (!info.exists || info.plateCommitment !== row.plate_commitment) continue;
      vehicles.push({ row, active, lastMileage: info.lastMileage, pendingIndexPlusOne: state.pendingIndexPlusOne });
    }
    return vehicles;
  });
}

export async function canAccessOwner(wallet) {
  const rows = confirmedVehicles(wallet);
  return rows.length > 0 && (isVerifiedProfile(wallet) || (await getOwnerVehicles(wallet, rows)).length > 0);
}

export async function ownerDashboard(wallet) {
  const rows = confirmedVehicles(wallet);
  const vehicles = await getOwnerVehicles(wallet, rows);
  if (!vehicles.length && !(rows.length && isVerifiedProfile(wallet))) {
    throw new HttpError(403, 'Aucun véhicule enregistré pour ce portefeuille.');
  }

  const latestRequest = getDatabase().prepare(`
    SELECT n.id,m.maintenance_type AS maintenanceType,m.block_timestamp AS submittedAt,g.name AS garageName
    FROM OWNER_NOTIFICATIONS n JOIN NOTIFICATIONS parent ON parent.id=n.notification_id
    LEFT JOIN MAINTENANCE_RECORDS m ON m.id=parent.maintenance_id
    LEFT JOIN GARAGES g ON g.wallet_address=m.garage_wallet
    WHERE n.registry=? AND n.owner_wallet=? AND n.vehicle_id=? AND n.record_index=?
    ORDER BY parent.id DESC LIMIT 1
  `);
  return { unverifiedCount: rows.length - vehicles.length, vehicles: vehicles.map(({ row, active, lastMileage, pendingIndexPlusOne }) => {
    const index = active ? pendingIndexPlusOne - 1n : -1n;
    const hasRequest = !active || pendingIndexPlusOne > 0n;
    const request = hasRequest ? latestRequest.get(registryAddress, wallet, row.vehicle_id, index) : null;
    return {
      publicId: row.public_id,
      brand: row.brand,
      model: row.model,
      year: row.year,
      registrationNumber: unseal(row.plate_encrypted, row.vehicle_id),
      lastMileage: String(lastMileage),
      active,
      hasRequest,
      request: request ?? null,
    };
  }) };
}
