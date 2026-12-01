import { readFileSync } from 'node:fs';
import { Contract, FetchRequest, getAddress, isAddress, JsonRpcProvider } from 'ethers';
import { chainId, registryAddress, rpcUrl } from '../config/ethereum.js';
import { HttpError } from '../middleware/errorHandler.js';

const artifact = new URL('../../blockchain/artifacts/contracts/VehicleRegistry.sol/VehicleRegistry.json', import.meta.url);
const legacyEvents = [
  'event MaintenanceAdded(bytes32 indexed vehicleId,uint256 mileage,address indexed garage,uint256 timestamp,uint8 maintenanceType,bytes32 detailsHash)',
  'event OwnershipProposed(bytes32 indexed vehicleId,address indexed proposedOwner,uint256 timestamp)',
  'event OwnershipAccepted(bytes32 indexed vehicleId,address indexed owner,uint256 timestamp)',
];
let client;

function getClient() {
  if (client) return client;
  if (!isAddress(registryAddress)) throw new HttpError(503, 'CONTRACT_ADDRESS absente ou invalide.');
  if (!['http:', 'https:'].includes(URL.parse(rpcUrl)?.protocol)) {
    throw new HttpError(503, 'RPC_URL doit être une URL HTTP ou HTTPS.');
  }

  let abi;
  try {
    ({ abi } = JSON.parse(readFileSync(artifact, 'utf8')));
  } catch {
    throw new HttpError(503, 'Artifact VehicleRegistry illisible. Compilez le projet Hardhat.');
  }
  if (!Array.isArray(abi) || !abi.length) throw new HttpError(503, 'ABI VehicleRegistry absente.');

  const request = new FetchRequest(rpcUrl);
  request.timeout = 5000;
  const provider = new JsonRpcProvider(request, chainId, { staticNetwork: true, cacheTimeout: -1 });
  const contract = new Contract(getAddress(registryAddress), [
    ...abi,
    ...legacyEvents,
    'function ownershipNonces(bytes32) view returns(uint256)',
    'function acceptVehicleOwnershipBySig((bytes32 vehicleId,address proposedOwner,uint256 nonce,uint256 deadline) acceptance,bytes signature)',
  ], provider);
  client = { contract, provider };
  return client;
}

export async function readRegistry(operation) {
  const { contract, provider } = getClient();
  try {
    if (process.env.INSTANCE_ID) {
      const metadata = await provider.send('hardhat_metadata', []);
      if (metadata.instanceId !== process.env.INSTANCE_ID) throw new HttpError(503,'Instance Hardhat différente de celle du déploiement isolé.');
    }
    const actualChainId = BigInt(await provider.send('eth_chainId', []));
    if (actualChainId !== BigInt(chainId)) throw new HttpError(503, `Réseau inattendu. Chaîne attendue : ${chainId}.`);
    const code = await provider.getCode(contract.target);
    if (code === '0x') throw new HttpError(503, 'Aucun contrat à CONTRACT_ADDRESS.');
    return await operation(contract, provider);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (error.code === 'TIMEOUT' || error.code === 'ETIMEDOUT') throw new HttpError(504, 'Délai RPC dépassé.');
    if (error.code === 'INVALID_ARGUMENT' || error.code === 'NUMERIC_FAULT') throw new HttpError(400, 'Argument Ethereum invalide.');
    if (error.code === 'CALL_EXCEPTION') {
      if (error.reason === 'Vehicle does not exist') throw new HttpError(404, 'Véhicule introuvable sur la chaîne.');
      if (error.reason === 'Invalid record index') throw new HttpError(404, 'Intervention introuvable sur la chaîne.');
    }
    throw new HttpError(503, 'Lecture du registre impossible. Vérifiez le RPC et le déploiement.');
  }
}

function jsonFields(result) {
  return Object.fromEntries(Object.entries(result.toObject()).map(([name, value]) =>
    [name, typeof value === 'bigint' ? value.toString() : value]));
}

export function checkConnection() {
  return readRegistry(async (contract, provider) => {
    const block = await provider.getBlock('latest');
    if (!block?.hash) throw new HttpError(503, 'Dernier bloc Ethereum indisponible.');
    let registryVersion = null;
    try { registryVersion = Number(await contract.registryVersion({ blockTag: block.number })); }
    catch (error) { if (!['BAD_DATA','CALL_EXCEPTION'].includes(error.code)) throw error; }
    return { chainId, contractAddress: contract.target, registryVersion, blockNumber: block.number, blockHash: block.hash };
  });
}

export function getAdmin() {
  return readRegistry(contract => contract.admin());
}

export function getWalletPermissions(address) {
  return readRegistry(async (contract,provider) => {
    const block = await provider.getBlockNumber();
    const at = {blockTag:block};
    const [admin,authorizedGarage] = await Promise.all([contract.admin(at),contract.authorizedGarages(address,at)]);
    return {admin,authorizedGarage,contractAddress:contract.target,block};
  });
}

export function registrationProof(transactionHash, vehicleId, commitment, admin, reservedOwner) {
  return readRegistry(async (contract, provider) => {
    const receipt = await provider.getTransactionReceipt(transactionHash);
    if (!receipt || receipt.status !== 1 || receipt.to !== contract.target || receipt.from !== admin ||
        (await provider.getBlock(receipt.blockNumber))?.hash !== receipt.blockHash ||
        await contract.admin() !== admin) throw new HttpError(422, 'Reçu de l’administrateur non confirmé pour ce registre.');
    const assignment = receipt.logs.filter(log => !log.removed && log.address === contract.target)
      .map(log => contract.interface.parseLog(log))
      .find(event => event?.args.vehicleId === vehicleId && (
        (event.name === 'OwnershipAssigned' && event.args.owner === reservedOwner) ||
        (event.name === 'OwnershipProposed' && event.args.proposedOwner === reservedOwner)
      ));
    if (reservedOwner && !assignment) {
      throw new HttpError(422,'Le reçu ne confirme pas le propriétaire réservé.');
    }
    const expected = contract.filters.VehicleRegistered(vehicleId, commitment, admin);
    const topics = await expected.getTopicFilter();
    const log = receipt.logs.find(log => log.address === contract.target && topics.every((topic, i) => log.topics[i] === topic));
    if (!log) throw new HttpError(422, 'Le reçu ne contient pas l’enregistrement réservé.');
    const event = contract.interface.parseLog(log);
    const info = await contract.getVehicleInfo(vehicleId);
    if (!info.exists || info.plateCommitment !== commitment) throw new HttpError(409, 'Engagement Ethereum différent de la réservation.');
    return { timestamp: Number(event.args.timestamp), ownerWallet: assignment?.name === 'OwnershipAssigned' ? reservedOwner : null };
  });
}

export function getFinalizedBlockNumber() {
  return readRegistry(async (_contract, provider) => {
    const block = await provider.getBlock('finalized');
    if (!block) throw new HttpError(503, 'Dernier bloc finalisé indisponible.');
    return block.number;
  });
}

export function getGarageAuthorization(address) {
  return readRegistry(async (contract, provider) => {
    const block = await provider.getBlockNumber();
    const authorized = await contract.authorizedGarages(getAddress(address), { blockTag: block });
    return { block, authorized };
  });
}

export async function isAuthorizedGarage(address) {
  return (await getGarageAuthorization(address)).authorized;
}

export function getVehicleInfo(vehicleId) {
  return readRegistry(async contract => jsonFields(await contract.getVehicleInfo(vehicleId)));
}


// Une ancienne fiche garde son adresse d’origine dans l’enveloppe authentifiée du sel.
export function mappedPassport(vehicleId, originalRegistry) {
  return readRegistry(async contract => {
    const original=getAddress(originalRegistry);
    let target=null,cursor=contract;
    const seen=new Set();
    while (cursor.target!==original) {
      if (seen.has(cursor.target)) throw new HttpError(409,'Boucle dans les registres sources.');
      seen.add(cursor.target);
      if (!target) {
        const state=await cursor.ownershipInfo(vehicleId);
        if (BigInt(state.owner)!==0n || BigInt(state.pendingOwner)!==0n) target=cursor;
      }
      const previous=await cursor.sourceRegistry();
      if (BigInt(previous)===0n) throw new HttpError(409,'Registre du passeport incompatible.');
      cursor=contract.attach(previous);
    }
    target ??= cursor;
    const info = await target.getVehicleInfo(vehicleId);
    return { exists: info.exists, plateCommitment: info.plateCommitment, contractAddress: target.target };
  });
}

export function getMaintenanceRecord(vehicleId, index) {
  return readRegistry(async contract => jsonFields(await contract.getMaintenanceRecord(vehicleId, index)));
}

export function getContractEvents(eventName = '*', fromBlock = 0, toBlock = 'latest') {
  return readRegistry(async contract => {
    if (eventName !== '*' && !contract.interface.hasEvent(eventName)) throw new HttpError(400, 'Événement inconnu.');
    const logs = await contract.queryFilter(eventName, fromBlock, toBlock);
    if (logs.some(log => log.error)) throw new HttpError(503, 'Un événement du registre est illisible avec cette ABI.');
    return logs.filter(log => log.args).map(log => ({
      name: log.eventName, args: jsonFields(log.args), blockNumber: log.blockNumber,
      blockHash: log.blockHash, transactionHash: log.transactionHash, logIndex: log.index,
    }));
  });
}

export function getTransactionEvents(transactionHash, expectedSigner) {
  return readRegistry(async (contract, provider) => {
    const receipt = await provider.getTransactionReceipt(transactionHash);
    if (!receipt) throw new HttpError(422, 'Transaction inconnue ou en attente de confirmation.');
    if (receipt.status !== 1) throw new HttpError(422, 'La transaction a échoué.');
    if ((await provider.getBlock(receipt.blockNumber))?.hash !== receipt.blockHash ||
        (expectedSigner && (receipt.to !== contract.target || receipt.from !== expectedSigner))) {
      throw new HttpError(422,'Le reçu ne correspond pas au bloc ou au signataire attendu.');
    }
    return receipt.logs.filter(log => !log.removed && log.address === contract.target)
      .map(log => contract.interface.parseLog(log)).filter(Boolean);
  });
}
