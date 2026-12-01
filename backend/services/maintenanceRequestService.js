import { getDatabase } from '../database/connection.js';
import { registryAddress } from '../config/ethereum.js';

export function disputes() {
  return getDatabase()
    .prepare(
      `SELECT m.vehicle_id AS vehicleId,m.record_index AS recordIndex,m.garage_wallet AS garage,
    m.reason_hash AS reasonHash,m.decision_hash AS transactionHash,r.reason FROM MAINTENANCE_RECORDS m
    LEFT JOIN DISPUTE_REASONS r ON r.record_id=m.id AND r.reason_hash=m.reason_hash AND r.author=m.decision_wallet
    WHERE m.registry=? AND m.status='REJECTED' ORDER BY m.id DESC`
    )
    .all(registryAddress);
}
