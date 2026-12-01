import { createHash } from 'node:crypto';
import { TypedDataEncoder, verifyTypedData, ZeroHash } from 'ethers';
import { getDatabase } from '../database/connection.js';
import { readRegistry } from './contractService.js';
import { chainId } from '../config/ethereum.js';
import { HttpError } from '../middleware/errorHandler.js';

import { maintenanceDecisionTypes as types, ownershipTypes } from '../../shared/ownerTypedData.mjs';
export { types };

export const digest = (data) => TypedDataEncoder.hash(data.domain, data.types, data.value);
export const hashReason = (reason) =>
  reason ? '0x' + createHash('sha256').update(reason, 'utf8').digest('hex') : ZeroHash;

export async function verifySubmissionBlock(provider, hash, registry, ownership = false) {
  const indexed = getDatabase()
    .prepare(
      `SELECT block_number, block_hash FROM BLOCKCHAIN_EVENTS
    WHERE transaction_hash=? AND contract_address=? AND chain_id=? AND event_name=? LIMIT 1`,
    )
    .get(hash, registry, chainId, ownership ? 'OwnershipProposed' : 'MaintenanceSubmitted');
  if (!indexed || (await provider.getBlock(indexed.block_number))?.hash !== indexed.block_hash)
    throw new HttpError(409, 'Le bloc de déclaration indexé est absent de cette chaîne.');
}

export function declaration(notice) {
  return readRegistry(async (contract, provider) => {
    const ownership = notice.record_index === -1;
    await verifySubmissionBlock(provider, notice.submission_hash, contract.target, ownership);
    const block = await provider.getBlock('latest');
    const at = { blockTag: block.number };
    const id = notice.vehicle_id,
      index = notice.record_index;
    if (ownership) {
      const [state, nonce, receipt, domain] = await Promise.all([contract.ownershipInfo(id, at),
        contract.ownershipNonces(id, at), provider.getTransactionReceipt(notice.submission_hash), contract.eip712Domain(at)]);
      const proposed = receipt?.logs.filter(log => !log.removed && log.address === contract.target)
        .map(log => contract.interface.parseLog(log)).find(e => e?.name === 'OwnershipProposed' &&
          e.args.vehicleId === id && e.args.proposedOwner === notice.owner_wallet);
      if (!proposed || receipt.status !== 1 || (await provider.getBlock(receipt.blockNumber))?.hash !== receipt.blockHash ||
          state.pendingOwner !== notice.owner_wallet || state.ownershipAccepted || domain.name !== 'AutoTrust' ||
          domain.version !== '1' || domain.chainId !== BigInt(chainId) || domain.verifyingContract !== contract.target)
        throw new HttpError(409, 'Le registre ne confirme plus cette proposition de propriété.');
      const now = Math.max(block.timestamp, Math.floor(Date.now()/1000));
      if (now >= notice.expires_at) throw new HttpError(410, 'La demande de rattachement a expiré.');
      return {kind:'ownership', owner:state.pendingOwner, now, expires:notice.expires_at,
        blockNumber:block.number, blockHash:block.hash, timestamp:Number(proposed.args.timestamp),
        domain:{name:domain.name,version:domain.version,chainId,verifyingContract:contract.target},
        fields:{vehicleId:id,proposedOwner:state.pendingOwner,nonce:String(nonce)}};
    }
    const [record, owner, nonce, domain, receipt] = await Promise.all([
      contract.getMaintenanceRecord(id, index, at),
      contract.vehicleOwners(id, at),
      contract.decisionNonces(id, index, at),
      contract.eip712Domain(at),
      provider.getTransactionReceipt(notice.submission_hash),
    ]);
    const event = receipt?.logs
      .filter((l) => !l.removed && l.address === contract.target)
      .map((l) => contract.interface.parseLog(l))
      .find(
        (e) =>
          e?.name === 'MaintenanceSubmitted' && e.args.vehicleId === id && e.args.recordIndex === BigInt(index),
      );
    if (
      receipt?.status !== 1 ||
      !event ||
      (await provider.getBlock(receipt.blockNumber))?.hash !== receipt.blockHash ||
      event.args.owner !== owner ||
      owner !== notice.owner_wallet ||
      event.args.detailsHash !== record.detailsHash ||
      event.args.garage !== record.garage ||
      event.args.mileage !== record.mileage ||
      event.args.maintenanceType !== record.maintenanceType
    )
      throw new HttpError(409, 'La chaîne ne confirme plus cette déclaration.');
    if (
      domain.name !== 'AutoTrust' ||
      domain.version !== '1' ||
      domain.chainId !== BigInt(chainId) ||
      domain.verifyingContract !== contract.target
    )
      throw new HttpError(409, 'Domaine Ethereum incompatible.');
    if (record.status !== 0n) throw new HttpError(409, 'Cette intervention a déjà reçu une décision finale.');
    const expires = Number(record.timestamp) + 7 * 86400;
    const now = Math.max(block.timestamp, Math.floor(Date.now() / 1000));
    if (now >= expires) throw new HttpError(410, 'Le délai de décision a expiré.');
    return {
      domain: { name: domain.name, version: domain.version, chainId, verifyingContract: contract.target },
      owner,
      now,
      expires,
      blockNumber: block.number,
      blockHash: block.hash,
      timestamp: Number(record.timestamp),
      fields: {
        vehicleId: id,
        recordIndex: String(index),
        mileage: String(record.mileage),
        garage: record.garage,
        maintenanceType: Number(record.maintenanceType),
        detailsHash: record.detailsHash,
        nonce: String(nonce),
      },
    };
  });
}
export function typedDecision(
  state,
  decision,
  reasonHash,
  deadline = Math.min(state.now + 900, state.expires - 1),
) {
  if (deadline < state.now || deadline >= state.expires)
    throw new HttpError(410, 'Signature expirée. Préparez une nouvelle décision.');
  if (state.kind === 'ownership') {
    if (decision !== 1 || reasonHash !== ZeroHash) throw new HttpError(400, 'Une acceptation de propriété est requise.');
    return {domain:state.domain,types:ownershipTypes,value:{...state.fields,deadline:String(deadline)}};
  }
  return {
    domain: state.domain,
    types,
    value: { ...state.fields, decision, reasonHash, deadline: String(deadline) },
  };
}
export function verifyDecision(data, signature, owner) {
  let recovered;
  try {
    recovered = verifyTypedData(data.domain, data.types, data.value, signature);
  } catch {
    /* Report a generic signature error. */
  }
  if (recovered !== owner) throw new HttpError(403, 'Signature EIP-712 étrangère ou invalide.');
}
