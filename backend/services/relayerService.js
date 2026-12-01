import { queueRetry } from './notificationService.js';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Wallet, getAddress, keccak256 } from 'ethers';
import { getDatabase } from '../database/connection.js';
import { chainId, registryAddress } from '../config/ethereum.js';
import { HttpError } from '../middleware/errorHandler.js';
import { readRegistry } from './contractService.js';
import { declaration, digest, typedDecision, verifyDecision, verifySubmissionBlock } from './eip712Service.js';

function encryptionKey() {
  if (!/^[a-f0-9]{64}$/i.test(process.env.TOKEN_ENCRYPTION_KEY ?? ''))
    throw new HttpError(503, 'Chiffrement du relais non configuré.');
  return Buffer.from(process.env.TOKEN_ENCRYPTION_KEY, 'hex');
}
function protect(raw, hash) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(Buffer.from(hash));
  const body = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}
function recoverRaw(envelope, hash) {
  const bytes = Buffer.from(envelope, 'base64');
  const cipher = createDecipheriv('aes-256-gcm', encryptionKey(), bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(hash));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8');
}
export function getRelayerWallet(provider) {
  try {
    const wallet = new Wallet(process.env.RELAYER_PRIVATE_KEY, provider);
    if (wallet.address === getAddress(process.env.RELAYER_ADDRESS)) return wallet;
  } catch {
    /* The key must never reach error logs. */
  }
  throw new HttpError(503, 'Configuration du portefeuille relais invalide.');
}

async function authorizedRelayer(contract, provider) {
  const wallet = getRelayerWallet(provider);
  if (!(await contract.authorizedRelayers(wallet.address)))
    throw new HttpError(503, 'Le relais AutoTrust doit être autorisé sur le registre par l’administrateur.');
  return wallet;
}

export async function checkRelayerAuthorization() {
  await readRegistry(authorizedRelayer);
}

export function relayStatus(id) {
  const row = getDatabase()
    .prepare(
      `SELECT id AS requestId,decision_status AS status,decision,
    CASE WHEN record_index=-1 THEN 'ownership' ELSE 'maintenance' END AS kind,
    relay_transaction_hash AS transactionHash FROM OWNER_DECISIONS WHERE id=? AND registry=? AND chain_id=?`,
    )
    .get(id, registryAddress, chainId);
  if (!row) throw new HttpError(404, 'Demande introuvable.');
  return row;
}

async function reconcile(requestId) {
  const db = getDatabase();
  const row = db
    .prepare(
      `SELECT t.*,d.vehicle_id,d.record_index,d.owner_wallet,d.decision,d.reason_hash,n.submission_hash
    FROM RELAYER_TRANSACTIONS t JOIN OWNER_DECISIONS d ON d.id=t.request_id JOIN OWNER_NOTIFICATIONS n ON n.id=d.notification_id
    WHERE request_id=? AND d.registry=? AND d.chain_id=?`,
    )
    .get(requestId, registryAddress, chainId);
  if (!row || row.status !== 'pending') return;
  await readRegistry(async (contract, provider) => {
    const ownership = row.record_index === -1;
    await verifySubmissionBlock(provider, row.submission_hash, contract.target, ownership);
    const hash = row.transaction_hash;
    async function finish(status, confirmedAt = null) {
      let retry = false;
      if (status === 'failed' && ownership) {
        retry = (await contract.ownershipInfo(row.vehicle_id)).pendingOwner === row.owner_wallet;
      } else if (status === 'failed') {
        const record = await contract.getMaintenanceRecord(row.vehicle_id, row.record_index);
        const head = await provider.getBlock('latest');
        retry = record.status === 0n && BigInt(head.timestamp) < record.timestamp + 7n * 86400n;
      }
      db.transaction(() => {
        const saved = db
          .prepare(
            "UPDATE RELAYER_TRANSACTIONS SET status=?,encrypted_tx=NULL,updated_at=unixepoch() WHERE request_id=? AND status='pending'",
          )
          .run(status, requestId);
        if (!saved.changes) return;
        db.prepare('UPDATE OWNER_DECISIONS SET decision_status=?,confirmed_at=? WHERE id=?').run(
          status,
          confirmedAt,
          requestId,
        );
        if (retry) queueRetry(db, requestId, hash);
      }).immediate();
    }
    let receipt = await provider.getTransactionReceipt(hash);
    if (!receipt) {
      if ((await provider.getTransactionCount(row.relayer, 'finalized')) > row.nonce) {
        if (!(await provider.getTransactionReceipt(hash))) {
          await finish('failed');
        }
        return;
      }
      if (!(await provider.getTransaction(hash))) {
        const raw = recoverRaw(row.encrypted_tx, hash);
        if (keccak256(raw) !== hash) throw new HttpError(503, 'Journal du relais incohérent.');
        db.prepare(
          'UPDATE RELAYER_TRANSACTIONS SET retry_count=retry_count+1,updated_at=unixepoch() WHERE request_id=?',
        ).run(requestId);
        await provider.broadcastTransaction(raw);
      }
      receipt = await provider.getTransactionReceipt(hash);
    }
    if (
      !receipt ||
      receipt.hash !== hash ||
      receipt.to !== contract.target ||
      receipt.from !== row.relayer ||
      (await provider.getBlock(receipt.blockNumber))?.hash !== receipt.blockHash
    )
      return;
    const finalized = await provider.getBlock('finalized');
    if (!finalized || finalized.number < receipt.blockNumber) return;
    const name = ownership ? 'OwnershipAccepted' : row.decision === 1 ? 'MaintenanceApproved' : 'MaintenanceRejected';
    const matched = receipt.logs
      .filter((l) => !l.removed && l.address === contract.target && l.transactionHash === hash)
      .map((l) => contract.interface.parseLog(l))
      .find(
        (e) =>
          e?.name === name &&
          e.args.vehicleId === row.vehicle_id &&
          (ownership || e.args.recordIndex === BigInt(row.record_index)) &&
          e.args.owner === row.owner_wallet &&
          (row.decision === 1 || e.args.reasonHash === row.reason_hash),
      );
    const status = receipt.status === 1 && matched ? 'confirmed' : 'failed';
    await finish(status, status === 'confirmed' ? Number(matched.args.timestamp) : null);
  });
}
export async function refreshRelay(id) {
  const current = relayStatus(id);
  if (current.status === 'pending') await reconcile(id);
  if (current.status === 'confirmed') {
    await readRegistry(async (_contract, provider) => {
      const receipt = await provider.getTransactionReceipt(current.transactionHash);
      if (
        !receipt ||
        receipt.status !== 1 ||
        (await provider.getBlock(receipt.blockNumber))?.hash !== receipt.blockHash
      )
        throw new HttpError(409, 'La chaîne accessible ne confirme plus ce reçu.');
    });
  }
  return relayStatus(id);
}
export async function resumeRelays() {
  const ids = getDatabase()
    .prepare(
      "SELECT request_id FROM RELAYER_TRANSACTIONS WHERE registry=? AND chain_id=? AND status='pending' ORDER BY nonce",
    )
    .all(registryAddress, chainId);
  for (const { request_id } of ids) await reconcile(request_id);
}

export async function submitOwnerDecision(notice, ownerWallet, signature) {
  const db = getDatabase();
  const prepared = db.prepare('SELECT * FROM OWNER_DECISIONS WHERE notification_id=?').get(notice.id);
  if (!prepared) throw new HttpError(409, 'Préparez la décision avant de signer.');
  if (ownerWallet !== notice.owner_wallet)
    throw new HttpError(403, 'Le portefeuille ne correspond pas au propriétaire.');
  const data = JSON.parse(prepared.typed_data);
  verifyDecision(data, signature, ownerWallet);
  if (prepared.decision_status !== 'prepared') return refreshRelay(prepared.id);
  try {
    await enqueueDecision(notice, prepared, data, signature);
  } catch (error) {
    const current = db
      .prepare('SELECT decision_status,typed_data FROM OWNER_DECISIONS WHERE id=?')
      .get(prepared.id);
    if (!current || current.decision_status === 'prepared' || current.typed_data !== prepared.typed_data)
      throw error;
  }
  // The journal is durable even if the RPC drops the broadcast response.
  try {
    return await refreshRelay(prepared.id);
  } catch {
    return relayStatus(prepared.id);
  }
}

async function enqueueDecision(notice, prepared, data, signature) {
  const db = getDatabase();
  const state = await declaration(notice);
  const fresh = typedDecision(state, prepared.decision, prepared.reason_hash, Number(data.value.deadline));
  if (digest(fresh) !== digest(data))
    throw new HttpError(409, 'La déclaration a changé. Recommencez la vérification.');
  await readRegistry(async (contract, provider) => {
    const wallet = await authorizedRelayer(contract, provider);
    const fn =
      contract.connect(wallet)[state.kind === 'ownership' ? 'acceptVehicleOwnershipBySig' :
        prepared.decision === 1 ? 'approveMaintenanceBySig' : 'rejectMaintenanceBySig'];
    const gas = await fn.estimateGas(data.value, signature);
    const tx = await wallet.populateTransaction({
      ...(await fn.populateTransaction(data.value, signature)),
      gasLimit: (gas * 12n) / 10n,
    });
    if ((await provider.getBalance(wallet.address)) < tx.gasLimit * (tx.maxFeePerGas ?? tx.gasPrice))
      throw new HttpError(503, 'Solde du relais insuffisant.');
    const raw = await wallet.signTransaction(tx),
      hash = keccak256(raw);
    db.transaction(() => {
      const current = db.prepare('SELECT * FROM OWNER_DECISIONS WHERE id=?').get(prepared.id);
      if (current?.typed_data !== prepared.typed_data)
        throw new HttpError(409, 'La décision préparée a changé.');
      if (current.decision_status !== 'prepared') return;
      if (
        db
          .prepare('SELECT 1 FROM RELAYER_TRANSACTIONS WHERE chain_id=? AND relayer=? AND nonce=?')
          .get(chainId, wallet.address, tx.nonce)
      )
        throw new HttpError(409, 'Le relais traite une autre transaction. Réessayez.');
      if (
        !db
          .prepare(
            `UPDATE OWNER_NOTIFICATIONS SET used_at=unixepoch() WHERE id=? AND registry=? AND owner_wallet=?
            AND used_at IS NULL AND expires_at>unixepoch() AND EXISTS (
              SELECT 1 FROM VEHICLES v WHERE v.vehicle_id=OWNER_NOTIFICATIONS.vehicle_id
              AND v.status='confirmed' AND v.archived_at IS NULL
            )`,
          )
          .run(notice.id, registryAddress, prepared.owner_wallet).changes
      )
        throw new HttpError(410, 'Cette demande est expirée ou a déjà reçu une décision.');
      db.prepare(
        `INSERT INTO RELAYER_TRANSACTIONS(request_id,registry,chain_id,relayer,nonce,transaction_hash,encrypted_tx)
        VALUES(?,?,?,?,?,?,?)`,
      ).run(prepared.id, registryAddress, chainId, wallet.address, tx.nonce, hash, protect(raw, hash));
      db.prepare(
        "UPDATE OWNER_DECISIONS SET signature_status='verified',decision_status='pending',relay_transaction_hash=? WHERE id=?",
      ).run(hash, prepared.id);
    }).immediate();
  });
}
