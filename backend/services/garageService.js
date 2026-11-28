import { getDatabase } from '../database/connection.js';
import { HttpError } from '../middleware/errorHandler.js';
import { findRegistryEvent, getGarageSnapshot } from './registryService.js';

const fields = `wallet_address AS walletAddress, name, status,
  strftime('%Y-%m-%dT%H:%M:%fZ', created_at) AS createdAt`;

async function verifiedStatus(walletAddress, transactionHash, eventNames) {
  const event = await findRegistryEvent(transactionHash, walletAddress, eventNames);
  const snapshot = await getGarageSnapshot(walletAddress);
  const eventStatus = event.name === 'GarageAuthorized' ? 'authorized' : 'revoked';
  if (eventStatus !== snapshot.status) throw new HttpError(409, 'Cet événement ne correspond plus au statut du contrat.');
  return snapshot;
}

export async function createGarage({ walletAddress, name, transactionHash }) {
  const { status, block } = await verifiedStatus(walletAddress, transactionHash, ['GarageAuthorized']);
  const db = getDatabase();
  return db.transaction(() => {
    const newer = db.prepare(`
      SELECT status, status_block FROM REGISTRY_GARAGES WHERE wallet_address = ? AND status_block > ?
    `).get(walletAddress, block);
    if (newer && newer.status !== status) throw new HttpError(409, 'Un bloc plus récent a déjà été synchronisé.');
    const garage = db.prepare(`
      INSERT INTO GARAGES (wallet_address, name, status, status_block) VALUES (?, ?, ?, ?)
      ON CONFLICT(wallet_address) DO NOTHING RETURNING ${fields}
    `).get(walletAddress, name, status, newer?.status_block ?? block);
    if (!garage) throw new HttpError(409, 'Garage déjà enregistré.');
    return garage;
  }).immediate();
}

export function listGarages() {
  return getDatabase().prepare(`
    SELECT ${fields} FROM GARAGES
    UNION ALL
    SELECT wallet_address, NULL, status, NULL FROM REGISTRY_GARAGES AS r
    WHERE status IS NOT NULL AND NOT EXISTS (SELECT 1 FROM GARAGES WHERE wallet_address = r.wallet_address)
    ORDER BY name COLLATE NOCASE, walletAddress
  `).all();
}

export async function syncGarageStatus(walletAddress, transactionHash) {
  const { status, block } = await verifiedStatus(walletAddress, transactionHash, ['GarageAuthorized', 'GarageRevoked']);
  const db = getDatabase();
  return db.transaction(() => {
    const registered = db.prepare('SELECT 1 FROM GARAGES WHERE wallet_address = ?').get(walletAddress);
    const update = registered
      ? `UPDATE GARAGES SET status = ?, status_block = ? WHERE wallet_address = ?
          AND (status_block IS NULL OR status_block <= ?) RETURNING ${fields}`
      : `UPDATE REGISTRY_GARAGES SET status = ?, status_block = ? WHERE wallet_address = ?
          AND (status_block IS NULL OR status_block <= ?)
          RETURNING wallet_address AS walletAddress, NULL AS name, status, NULL AS createdAt`;
    const garage = db.prepare(update).get(status, block, walletAddress, block);
    if (garage) return garage;
    if (!registered && !db.prepare('SELECT 1 FROM REGISTRY_GARAGES WHERE wallet_address = ?').get(walletAddress)) {
      throw new HttpError(404, 'Garage introuvable.');
    }
    throw new HttpError(409, 'Un bloc plus récent a déjà été synchronisé.');
  }).immediate();
}
