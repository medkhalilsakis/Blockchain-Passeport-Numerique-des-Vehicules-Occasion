import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { registryAddress, chainId } from '../config/ethereum.js';
import { getDatabase } from '../database/connection.js';
import { HttpError } from '../middleware/errorHandler.js';
import { declaration, typedDecision, hashReason } from '../services/eip712Service.js';
import { checkRelayerAuthorization, submitOwnerDecision, refreshRelay } from '../services/relayerService.js';
import { unseal } from '../services/ownerIdentity.js';
import { openReviewDocument } from '../services/documentService.js';

const prepareBody = z.strictObject({
  decision: z.union([z.literal(1), z.literal(2)]),
  reason: z.string().trim().min(1).max(2000).optional(),
});
const submitBody = z.strictObject({
  signature: z.string().regex(/^0x[0-9a-f]{130}$/i),
});
function notice(req, allowUsed = false) {
  const db = getDatabase();
  const row = db.prepare(`SELECT n.* FROM OWNER_NOTIFICATIONS n JOIN VEHICLES v ON v.vehicle_id=n.vehicle_id
    WHERE n.id=? AND n.registry=? AND n.owner_wallet=? AND v.status='confirmed' AND v.archived_at IS NULL`)
    .get(z.uuid().parse(req.params.requestId), registryAddress, req.user.address);
  if (!row) throw new HttpError(404, 'Demande introuvable.');
  if (row.used_at) {
    if (!allowUsed) throw new HttpError(410, 'Une décision a déjà été envoyée.');
    return row;
  }
  const now = Math.floor(Date.now() / 1000);
  if (row.expires_at <= now) {
    if (row.record_index !== -1) throw new HttpError(410, 'Le délai de décision a expiré.');
    // Les propositions de l’ancien registre restent accessibles depuis le tableau de bord.
    row.expires_at = now + 7 * 86400;
    db.prepare('UPDATE OWNER_NOTIFICATIONS SET expires_at=? WHERE id=? AND used_at IS NULL').run(row.expires_at, row.id);
  }
  return row;
}

function processing(row) {
  const id = getDatabase().prepare('SELECT id FROM OWNER_DECISIONS WHERE notification_id=?').pluck().get(row.id);
  if (!id || !row.used_at) throw new HttpError(404, 'Décision introuvable.');
  return refreshRelay(id);
}
function metadata(row, state) {
  if (state.kind === 'ownership') {
    return getDatabase().prepare('SELECT brand,model,plate_encrypted FROM VEHICLES WHERE vehicle_id=?').get(row.vehicle_id);
  }
  return getDatabase()
    .prepare(
      `SELECT m.id,m.description,d.id AS documentId,v.brand,v.model,v.plate_encrypted,g.name AS garageName
    FROM MAINTENANCE_RECORDS m LEFT JOIN VEHICLES v ON v.vehicle_id=m.vehicle_id LEFT JOIN GARAGES g ON g.wallet_address=m.garage_wallet
    LEFT JOIN DOCUMENTS d ON d.id=m.document_id AND d.vehicle_id=m.vehicle_id AND d.document_hash=m.details_hash AND d.uploader_wallet=m.garage_wallet
    WHERE m.registry=? AND m.vehicle_id=? AND m.record_index=? AND m.transaction_hash=? AND m.details_hash=? AND m.garage_wallet=?`,
    )
    .get(
      registryAddress,
      row.vehicle_id,
      row.record_index,
      row.submission_hash,
      state.fields.detailsHash,
      state.fields.garage,
    );
}
export async function accessReview(req, res) {
  const row = notice(req, true);
  if (row.used_at) {
    return res.json({ processing: await processing(row) });
  }
  const state = await declaration(row),
    meta = metadata(row, state);
  if (!meta) throw new HttpError(409, 'Indexation de la déclaration incomplète.');
  res.json({
    kind: state.kind ?? 'maintenance',
    ...state.fields,
    ownerWallet: state.owner,
    chainId,
    contractAddress: state.domain.verifyingContract,
    blockNumber: state.blockNumber,
    blockHash: state.blockHash,
    timestamp: state.timestamp,
    expiresAt: state.expires,
    brand: meta.brand,
    model: meta.model,
    registrationNumber: unseal(meta.plate_encrypted, row.vehicle_id),
    garageName: meta.garageName,
    description: meta.description,
    hasDocument: Boolean(meta.documentId),
  });
}
export async function reviewDocument(req, res) {
  const row = notice(req);
  if (row.record_index === -1) throw new HttpError(404,'Aucun justificatif associé à ce rattachement.');
  const meta = metadata(row, await declaration(row));
  if (!meta?.documentId) throw new HttpError(404, 'Justificatif indisponible.');
  const { handle, filename, mimeType } = await openReviewDocument(meta.documentId);
  try {
    res.attachment(filename).type(mimeType);
    await pipeline(handle.createReadStream(), res);
  } finally {
    await handle.close();
  }
}
export async function prepareReview(req, res) {
  const body = prepareBody.parse(req.body), row = notice(req);
  if (Boolean(body.reason) !== (body.decision === 2))
    throw new HttpError(400, 'Un motif est requis uniquement pour une contestation.');
  const state = await declaration(row);
  await checkRelayerAuthorization();
  const reasonHash = hashReason(body.reason),
    data = typedDecision(state, body.decision, reasonHash);
  const db = getDatabase();
  db.transaction(() => {
    notice(req);
    const saved = db
      .prepare(
        `INSERT INTO OWNER_DECISIONS(id,notification_id,registry,chain_id,vehicle_id,record_index,owner_wallet,decision,reason_hash,eip712_nonce,typed_data)
      VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(notification_id) DO UPDATE SET decision=excluded.decision,reason_hash=excluded.reason_hash,
      eip712_nonce=excluded.eip712_nonce,typed_data=excluded.typed_data WHERE decision_status='prepared'`,
      )
      .run(
        randomUUID(),
        row.id,
        registryAddress,
        chainId,
        row.vehicle_id,
        row.record_index,
        row.owner_wallet,
        body.decision,
        reasonHash,
        state.fields.nonce,
        JSON.stringify(data),
      );
    if (!saved.changes) throw new HttpError(409, 'Signature déjà acceptée.');
    if (body.reason)
      db.prepare('INSERT INTO DISPUTE_REASONS VALUES(?,?,?,?) ON CONFLICT DO NOTHING').run(
        metadata(row, state).id,
        reasonHash,
        body.reason,
        row.owner_wallet,
      );
  }).immediate();
  res.json(data);
}
export async function submitReview(req, res) {
  const { signature } = submitBody.parse(req.body);
  const result = await submitOwnerDecision(
    notice(req, true),
    req.user.address,
    signature,
  );
  res.status(result.status === 'pending' ? 202 : 200).json(result);
}
export async function reviewStatus(req, res) {
  res.json(await processing(notice(req, true)));
}
