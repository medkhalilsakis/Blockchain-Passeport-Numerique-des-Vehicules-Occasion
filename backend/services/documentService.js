import { randomBytes, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, unlink } from 'node:fs/promises';
import { join, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDatabase } from '../database/connection.js';
import { HttpError } from '../middleware/errorHandler.js';
import { fileHash } from '../utils/fileHash.js';
import { getRegistryAdmin } from './registryService.js';
import { readRegistry } from './contractService.js';

const uploads = process.env.AUTOTRUST_UPLOAD_DIR || fileURLToPath(new URL('../uploads/', import.meta.url));
const extensions = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };

export async function createDocument(vehicleId, uploader, file, description) {
  await readRegistry(async (contract,provider) => {
    const at={blockTag:await provider.getBlockNumber()};
    await contract.getVehicleInfo(vehicleId,at);
    const state=await contract.ownershipInfo(vehicleId,at);
    if (!state.ownershipAccepted || state.owner===uploader || state.pendingIndexPlusOne!==0n)
      throw new HttpError(409,'Propriété à confirmer, garage identique au propriétaire ou déclaration déjà ouverte.');
  });
  const documentHash = await fileHash(file.buffer);
  const id = randomUUID();
  const storageName = `${randomBytes(24).toString('hex')}.${extensions[file.mimetype]}`;
  const path = join(uploads, storageName);
  await mkdir(uploads, { recursive: true, mode: 0o700 });
  const handle = await open(path, 'wx', 0o600);
  try {
    await handle.writeFile(file.buffer).finally(() => handle.close());
    const db = getDatabase();
    const result = db.transaction(() => {
      db.prepare('INSERT INTO REGISTRY_VEHICLES (vehicle_id) VALUES (?) ON CONFLICT DO NOTHING').run(vehicleId);
      const inserted = db.prepare(`
        INSERT INTO DOCUMENTS (id, vehicle_id, uploader_wallet, original_name, storage_name,
                               document_hash, mime_type, size_bytes, status, maintenance_description)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?) ON CONFLICT(document_hash) DO NOTHING
      `).run(id, vehicleId, uploader, file.originalname, storageName, documentHash, file.mimetype, file.size, description ?? null);
      const document = db.prepare(`
        SELECT id, vehicle_id AS vehicleId, document_hash AS documentHash, mime_type AS mimeType,
               size_bytes AS sizeBytes, created_at AS createdAt, status FROM DOCUMENTS
        WHERE document_hash = ? AND vehicle_id = ? AND uploader_wallet = ? AND maintenance_description IS ?
      `).get(documentHash, vehicleId, uploader, description ?? null);
      if (!inserted.changes && (!description || document?.status !== 'pending')) {
        throw new HttpError(409, 'Un document avec cette empreinte existe déjà.');
      }
      return { ...document, reused: !inserted.changes };
    }).immediate();
    if (result.reused) await unlink(path);
    return result;
  } catch (error) {
    await unlink(path).catch(cause => { if (cause.code !== 'ENOENT') throw cause; });
    if (error.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') throw new HttpError(404, 'Véhicule introuvable.');
    throw error;
  }
}

function findDocument(id) {
  const document = getDatabase().prepare(`
    SELECT id, uploader_wallet, storage_name, document_hash, mime_type, status FROM DOCUMENTS WHERE id = ?
  `).get(id);
  if (!document) throw new HttpError(404, 'Document introuvable.');
  return document;
}

async function openStoredFile(name) {
  if (win32.basename(name) !== name || /[:\x00]/.test(name) || name === '..' || name === '.') {
    throw new HttpError(500, 'Référence de stockage invalide.');
  }
  const path = join(uploads, name);
  try {
    if (!(await lstat(path)).isFile()) return null;
    return await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export async function openDownload(id, wallet) {
  const document = findDocument(id);
  if (wallet.toLowerCase() !== document.uploader_wallet.toLowerCase() && wallet !== await getRegistryAdmin()) {
    throw new HttpError(403,'Accès à ce justificatif refusé.');
  }
  return openDocumentFile(id,document);
}

// The review controller resolves this ID only after checking the token and its on-chain declaration.
export function openReviewDocument(id) { return openDocumentFile(id,findDocument(id)); }

async function openDocumentFile(id,document) {
  const handle = await openStoredFile(document.storage_name);
  if (!handle) throw new HttpError(404, 'Fichier du justificatif introuvable.');
  return { handle, mimeType: document.mime_type, filename: `justificatif-${id}.${extensions[document.mime_type]}` };
}

export async function verifyDocument(id) {
  const document = findDocument(id);
  const result = { id, status: document.status };
  const handle = await openStoredFile(document.storage_name);
  if (!handle) return { ...result, valid: false, integrity: 'missing' };
  try {
    const actual = await fileHash(handle.createReadStream({ autoClose: false }));
    const valid = actual === document.document_hash.toLowerCase();
    return { ...result, valid, integrity: valid ? 'intact' : 'mismatch' };
  } finally {
    await handle.close();
  }
}
