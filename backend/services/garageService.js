import { getDatabase } from '../database/connection.js';
import { HttpError } from '../middleware/errorHandler.js';
import { findRegistryEvent, getGarageSnapshot } from './registryService.js';

const fields = 'wallet_address AS walletAddress, name, status';

async function verifiedStatus(walletAddress, transactionHash, eventNames) {
  const event = await findRegistryEvent(transactionHash, walletAddress, eventNames);
  const snapshot = await getGarageSnapshot(walletAddress);
  const eventStatus = event.name === 'GarageAuthorized' ? 'authorized' : 'revoked';
  if (eventStatus !== snapshot.status) throw new HttpError(409, 'Cet événement ne correspond plus au statut du contrat.');
  return snapshot;
}

export async function createGarage({ walletAddress, name, transactionHash }) {
  const { status, block } = await verifiedStatus(walletAddress, transactionHash, ['GarageAuthorized']);
  const garage = getDatabase().prepare(`
    INSERT INTO GARAGES (wallet_address, name, status, status_block) VALUES (?, ?, ?, ?)
    ON CONFLICT(wallet_address) DO NOTHING RETURNING ${fields}
  `).get(walletAddress, name, status, block);
  if (!garage) throw new HttpError(409, 'Garage déjà enregistré.');
  return garage;
}

export function listGarages() {
  return getDatabase().prepare(`SELECT ${fields} FROM GARAGES ORDER BY name COLLATE NOCASE, wallet_address`).all();
}

export async function syncGarageStatus(walletAddress, transactionHash) {
  const { status, block } = await verifiedStatus(walletAddress, transactionHash, ['GarageAuthorized', 'GarageRevoked']);
  const db = getDatabase();
  const garage = db.prepare(`
    UPDATE GARAGES SET status = ?, status_block = ? WHERE wallet_address = ?
      AND (status_block IS NULL OR status_block <= ?) RETURNING ${fields}
  `).get(status, block, walletAddress, block);
  if (garage) return garage;
  if (!db.prepare('SELECT 1 FROM GARAGES WHERE wallet_address = ?').get(walletAddress)) {
    throw new HttpError(404, 'Garage introuvable.');
  }
  throw new HttpError(409, 'Un bloc plus récent a déjà été synchronisé.');
}
