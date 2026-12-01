import { resumeRelays } from './relayerService.js';
import { notifyOwner, deliverNotifications } from './notificationService.js';
import { setTimeout as delay } from 'node:timers/promises';
import { chainId, registryAddress } from '../config/ethereum.js';
import { confirmReservation } from './vehicleReservation.js';
import { getDatabase } from '../database/connection.js';
import { getContractEvents, getFinalizedBlockNumber } from './contractService.js';

const batchSize = 500;
const pollMs = 4000;
let active;

function makeBatchWriter(db) {
  const journal = db.prepare(`
    INSERT INTO BLOCKCHAIN_EVENTS
      (transaction_hash, log_index, chain_id, contract_address, block_number, block_hash, event_name, args_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(transaction_hash, log_index) DO NOTHING
  `);
  const vehicleIdentity = db.prepare('INSERT INTO REGISTRY_VEHICLES VALUES (?) ON CONFLICT DO NOTHING');
  const garageIdentity = db.prepare('INSERT INTO REGISTRY_GARAGES (wallet_address) VALUES (?) ON CONFLICT DO NOTHING');
  const garageState = db.prepare(`
    INSERT INTO REGISTRY_GARAGES (wallet_address, status, status_block) VALUES (?, ?, ?)
    ON CONFLICT(wallet_address) DO UPDATE SET status = excluded.status, status_block = excluded.status_block
    WHERE status_block IS NULL OR status_block <= excluded.status_block
  `);
  const updateGarage = db.prepare(`
    UPDATE GARAGES SET status = ?, status_block = ? WHERE wallet_address = ?
    AND (status_block IS NULL OR status_block <= ?)
  `);
  const findDocument = db.prepare(`
    SELECT id, maintenance_description AS description FROM DOCUMENTS
    WHERE vehicle_id = ? AND uploader_wallet = ? AND document_hash = ? COLLATE NOCASE
  `);
  const confirm = db.prepare("UPDATE DOCUMENTS SET status = 'confirmed' WHERE id = ?");
  const maintenance = db.prepare(`
    INSERT INTO MAINTENANCE_RECORDS
      (vehicle_id, mileage, garage_wallet, maintenance_type, details_hash, transaction_hash, log_index, block_timestamp, document_id, description)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(transaction_hash, log_index) DO UPDATE SET
      vehicle_id = excluded.vehicle_id, mileage = excluded.mileage, garage_wallet = excluded.garage_wallet,
      maintenance_type = excluded.maintenance_type, details_hash = excluded.details_hash,
      block_timestamp = excluded.block_timestamp, document_id = excluded.document_id,
      description = COALESCE(excluded.description, MAINTENANCE_RECORDS.description)
  `);

  return db.transaction(events => {
    for (const event of events) {
      const { name, args, blockNumber, blockHash, transactionHash, logIndex } = event;
      const saved = journal.run(transactionHash, logIndex, chainId, registryAddress, blockNumber,
        blockHash, name, JSON.stringify(args));
      db.prepare('INSERT INTO AUDIT_LOGS(registry,tx,log_index,action,block_number) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING')
        .run(registryAddress,transactionHash,logIndex,name,blockNumber);
      if (!saved.changes) continue;

      switch (name) {
        case 'VehicleRegistered':
          vehicleIdentity.run(args.vehicleId);
          break;
        case 'OwnershipProposed':
        case 'OwnershipAssigned':
        case 'OwnershipAccepted': {
          vehicleIdentity.run(args.vehicleId);
          if (name === 'OwnershipProposed') {
            db.prepare("UPDATE VEHICLES SET owner_acceptance_status='pending' WHERE vehicle_id=? AND owner_wallet IS NULL").run(args.vehicleId);
            notifyOwner(db,event,args.proposedOwner,null);
          } else {
            db.prepare("UPDATE VEHICLES SET owner_wallet=?,owner_acceptance_status='owned' WHERE vehicle_id=? AND (registry_address=? OR proposed_wallet=?)")
              .run(args.owner,args.vehicleId,registryAddress,args.owner);
          }
          break;
        }
        case 'MaintenanceApproved':
        case 'MaintenanceRejected':
        case 'MaintenanceExpired': {
          const status = {MaintenanceApproved:'APPROVED',MaintenanceRejected:'REJECTED',MaintenanceExpired:'EXPIRED'}[name];
          const row = db.prepare(`UPDATE MAINTENANCE_RECORDS SET status=?,owner_decision_timestamp=?,decision_hash=?,
            decision_wallet=?,reason_hash=? WHERE registry=? AND vehicle_id=? AND record_index=? RETURNING id,review_owner`)
            .get(status,Number(args.timestamp),transactionHash,args.owner??args.caller,args.reasonHash??null,registryAddress,args.vehicleId,Number(args.recordIndex));
          if (!row) throw new Error('Déclaration source manquante. Vérifiez START_BLOCK.');
          notifyOwner(db,event,row.review_owner,row.id);
          break;
        }
        case 'GarageAuthorized':
        case 'GarageRevoked': {
          const status = name === 'GarageAuthorized' ? 'authorized' : 'revoked';
          garageState.run(args.garage, status, blockNumber);
          updateGarage.run(status, blockNumber, args.garage, blockNumber);
          break;
        }
        case 'MaintenanceSubmitted':
        case 'MaintenanceAdded': {
          vehicleIdentity.run(args.vehicleId);
          garageIdentity.run(args.garage);
          const document = findDocument.get(args.vehicleId, args.garage, args.detailsHash);
          const mileage = BigInt(args.mileage);
          // Au-delà de l'entier SQLite signé, le texte hexadécimal conserve les 256 bits.
          const storedMileage = mileage <= 0x7fffffffffffffffn ? mileage : `0x${mileage.toString(16)}`;
          maintenance.run(args.vehicleId, storedMileage, args.garage, Number(args.maintenanceType),
            args.detailsHash, transactionHash, logIndex, BigInt(args.timestamp), document?.id ?? null, document?.description ?? null);
          if (name === 'MaintenanceSubmitted') {
            const row = db.prepare(`UPDATE MAINTENANCE_RECORDS SET registry=?,record_index=?,status='PENDING',review_owner=?,baseline=?
              WHERE transaction_hash=? AND log_index=? RETURNING id`).get(registryAddress,Number(args.recordIndex),args.owner,
                String(args.lastMileage),transactionHash,logIndex);
            notifyOwner(db,event,args.owner,row.id);
          }
          if (document) confirm.run(document.id);
          break;
        }
      }
    }
  }).immediate;
}

async function follow(nextBlock, signal, ready) {
  let writeBatch;
  let retryMs = 1000;
  while (!signal.aborted) {
    let waitMs = pollMs;
    try {
      writeBatch ??= makeBatchWriter(getDatabase());
      const head = await getFinalizedBlockNumber();
      while (nextBlock <= head && !signal.aborted) {
        const end = Math.min(head, nextBlock + batchSize - 1);
        const events = await getContractEvents('*', nextBlock, end);
        if (signal.aborted) return;
        events.sort((a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex);
        writeBatch(events);
        for (const event of events) {
          if (event.name !== 'VehicleRegistered' || !event.args.plateCommitment) continue;
          const pending = getDatabase().prepare(`SELECT reservation_id FROM VEHICLES
            WHERE status='pending' AND vehicle_id=? AND plate_commitment=? AND registry_address=? AND expires_at>?`)
            .get(event.args.vehicleId, event.args.plateCommitment, registryAddress, Number(event.args.timestamp));
          if (pending) {
            try { await confirmReservation(pending.reservation_id, event.transactionHash, event.args.registeredBy); }
            catch (error) { if (![404, 409, 410, 422].includes(error.status)) throw error; }
          }
        }
        nextBlock = end + 1;
      }
      if (!signal.aborted) { ready(true); await deliverNotifications(); await resumeRelays(); }
      retryMs = 1000;
    } catch (error) {
      if (signal.aborted) return;
      writeBatch = undefined;
      waitMs = retryMs;
      retryMs = Math.min(30000, retryMs * 2);
      console.warn(`Indexation suspendue au bloc ${nextBlock}. Reprise dans ${waitMs} ms.`, error.message);
    }
    try {
      await delay(waitMs, undefined, { signal });
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }
}

export function startBlockchainListener() {
  if (active?.controller.signal.aborted) return active.done.then(startBlockchainListener);
  if (active) return active.ready;
  const raw = process.env.START_BLOCK ?? '0';
  const start = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(start)) {
    return Promise.reject(new Error('START_BLOCK doit être un numéro de bloc entier positif ou nul.'));
  }
  const controller = new AbortController();
  const { promise, resolve, reject } = Promise.withResolvers();
  active = { controller, ready: promise };
  active.done = follow(start, controller.signal, resolve).catch(reject).finally(() => {
    resolve(false);
    active = undefined;
  });
  return promise;
}

export async function stopBlockchainListener() {
  const current = active;
  if (current) {
    current.controller.abort();
    await current.done;
  }
}

export async function syncFinalizedEvents() {
  const head = await getFinalizedBlockNumber();
  const write = makeBatchWriter(getDatabase());
  for (let start=Number(process.env.START_BLOCK || 0); start<=head; start+=batchSize) {
    const events = await getContractEvents('*',start,Math.min(head,start+batchSize-1));
    write(events.sort((a,b)=>a.blockNumber-b.blockNumber || a.logIndex-b.logIndex));
  }
}
