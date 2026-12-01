import { readRegistry } from './contractService.js';
import { getDatabase } from '../database/connection.js';
import { HttpError } from '../middleware/errorHandler.js';
import { findRegistryEvent, getGarageSnapshot } from './registryService.js';

const fields = `wallet_address AS walletAddress, name, status, street, city, business_phone AS businessPhone, notes,
  strftime('%Y-%m-%dT%H:%M:%fZ', created_at) AS createdAt`;

function restoreGarageListing(db, walletAddress) {
  db.prepare('UPDATE REGISTRY_GARAGES SET archived_at = NULL WHERE wallet_address = ? AND archived_at IS NOT NULL').run(walletAddress);
}

async function verifiedStatus(walletAddress, transactionHash, eventNames) {
  const event = await findRegistryEvent(transactionHash, walletAddress, eventNames);
  const snapshot = await getGarageSnapshot(walletAddress);
  const eventStatus = event.name === 'GarageAuthorized' ? 'authorized' : 'revoked';
  if (eventStatus !== snapshot.status) throw new HttpError(409, 'Cet événement ne correspond plus au statut du contrat.');
  return snapshot;
}

export async function createGarage({ walletAddress, name, street, city, businessPhone, notes, transactionHash }) {
  const { status, block } = await verifiedStatus(walletAddress, transactionHash, ['GarageAuthorized']);
  const db = getDatabase();
  return db.transaction(() => {
    const indexed = db.prepare('SELECT status, status_block, archived_at FROM REGISTRY_GARAGES WHERE wallet_address = ?').get(walletAddress);
    if (indexed?.status_block > block && indexed.status !== status) throw new HttpError(409, 'Un bloc plus récent a déjà été synchronisé.');
    const garage = db.prepare(`
      INSERT INTO GARAGES (wallet_address,name,status,street,city,business_phone,notes,status_block) VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(wallet_address) DO UPDATE SET name = excluded.name, status = excluded.status,
        street = excluded.street, city = excluded.city, business_phone = excluded.business_phone,
        notes = excluded.notes, status_block = excluded.status_block
      WHERE ? RETURNING ${fields}
    `).get(walletAddress, name, status, street || null, city || null, businessPhone || null, notes || null,
      Math.max(block, indexed?.status_block ?? block), Number(Boolean(indexed?.archived_at)));
    if (!garage) throw new HttpError(409, 'Garage déjà enregistré.');
    restoreGarageListing(db, walletAddress);
    return garage;
  }).immediate();
}

export async function listGarages() {
  const garages = getDatabase().prepare(`
    SELECT ${fields},
      (SELECT archived_at FROM REGISTRY_GARAGES r WHERE r.wallet_address = g.wallet_address) AS archivedAt
    FROM GARAGES g
    UNION ALL
    SELECT wallet_address, NULL, status, NULL, NULL, NULL, NULL, NULL, archived_at FROM REGISTRY_GARAGES AS r
    WHERE status IS NOT NULL AND NOT EXISTS (SELECT 1 FROM GARAGES WHERE wallet_address = r.wallet_address)
    ORDER BY name COLLATE NOCASE, walletAddress
  `).all();
  if (!garages.length) return [];
  return readRegistry(async (contract, provider) => {
    const at = { blockTag: await provider.getBlockNumber() };
    return (await Promise.all(garages.map(async ({ archivedAt, ...garage }) => {
      const authorized = await contract.authorizedGarages(garage.walletAddress, at);
      if (archivedAt && !authorized) return null;
      return { ...garage, status: authorized ? 'authorized' : 'revoked' };
    }))).filter(Boolean);
  });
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
    if (garage) {
      if (status === 'authorized') restoreGarageListing(db, walletAddress);
      return garage;
    }
    if (!registered && !db.prepare('SELECT 1 FROM REGISTRY_GARAGES WHERE wallet_address = ?').get(walletAddress)) {
      throw new HttpError(404, 'Garage introuvable.');
    }
    throw new HttpError(409, 'Un bloc plus récent a déjà été synchronisé.');
  }).immediate();
}

export async function archiveGarage(walletAddress, transactionHash) {
  const { status } = transactionHash
    ? await verifiedStatus(walletAddress, transactionHash, ['GarageRevoked'])
    : await getGarageSnapshot(walletAddress);
  if (status !== 'revoked') throw new HttpError(409, 'Désactivez le garage sur Ethereum avant de le supprimer.');

  const saved = getDatabase().prepare(`
    UPDATE REGISTRY_GARAGES SET archived_at = COALESCE(archived_at, CURRENT_TIMESTAMP)
    WHERE wallet_address = ? AND (
      status IS NOT NULL OR EXISTS (SELECT 1 FROM GARAGES g WHERE g.wallet_address = REGISTRY_GARAGES.wallet_address)
    )
  `).run(walletAddress);
  if (!saved.changes) throw new HttpError(404, 'Garage introuvable.');
}
