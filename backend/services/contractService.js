import { readFileSync } from 'node:fs';
import { Contract, FetchRequest, getAddress, isAddress, JsonRpcProvider } from 'ethers';
import { chainId, registryAddress, rpcUrl } from '../config/ethereum.js';
import { HttpError } from '../middleware/errorHandler.js';

const artifact = new URL('../../blockchain/artifacts/contracts/VehicleRegistry.sol/VehicleRegistry.json', import.meta.url);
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
  const contract = new Contract(getAddress(registryAddress), abi, provider);
  client = { contract, provider };
  return client;
}

async function read(operation) {
  const { contract, provider } = getClient();
  try {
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
  return read(contract => ({ chainId, contractAddress: contract.target }));
}

export function getAdmin() {
  return read(contract => contract.admin());
}

export function getWalletPermissions(address) {
  return read(async (contract, provider) => {
    const block = await provider.getBlockNumber();
    const at = { blockTag: block };
    const [admin, authorizedGarage, vehicles] = await Promise.all([
      contract.admin(at), contract.authorizedGarages(getAddress(address), at), contract.getOwnedVehicles(address, at),
    ]);
    return { admin, authorizedGarage, ownsVehicle: vehicles.length > 0, contractAddress: contract.target, block };
  });
}

export function hasVehiclePermission(vehicleId, garage) {
  return read(contract => contract.isGarageAuthorizedForVehicle(vehicleId, garage));
}

export function registrationProof(transactionHash, vehicleId, commitment, admin) {
  return read(async (contract, provider) => {
    const receipt = await provider.getTransactionReceipt(transactionHash);
    if (!receipt || receipt.status !== 1 || receipt.to !== contract.target || receipt.from !== admin ||
        await contract.admin() !== admin) throw new HttpError(422, 'Reçu de l’administrateur non confirmé pour ce registre.');
    const expected = contract.filters.VehicleRegistered(vehicleId, commitment, admin);
    const topics = await expected.getTopicFilter();
    const log = receipt.logs.find(log => log.address === contract.target && topics.every((topic, i) => log.topics[i] === topic));
    if (!log) throw new HttpError(422, 'Le reçu ne contient pas l’enregistrement réservé.');
    const event = contract.interface.parseLog(log);
    const info = await contract.getVehicleInfo(vehicleId);
    if (!info.exists || info.plateCommitment !== commitment) throw new HttpError(409, 'Engagement Ethereum différent de la réservation.');
    return Number(event.args.timestamp);
  });
}

export function getFinalizedBlockNumber() {
  return read(async (_contract, provider) => {
    const block = await provider.getBlock('finalized');
    if (!block) throw new HttpError(503, 'Dernier bloc finalisé indisponible.');
    return block.number;
  });
}

export function getGarageAuthorization(address) {
  return read(async (contract, provider) => {
    const block = await provider.getBlockNumber();
    const authorized = await contract.authorizedGarages(getAddress(address), { blockTag: block });
    return { block, authorized };
  });
}

export async function isAuthorizedGarage(address) {
  return (await getGarageAuthorization(address)).authorized;
}

export function getVehicleInfo(vehicleId, address = registryAddress) {
  return read(async (contract, provider) => {
    if (getAddress(address) === contract.target) return jsonFields(await contract.getVehicleInfo(vehicleId));
    const archives = (process.env.PLATE_REGISTRY_ARCHIVES ?? '').toLowerCase().split(',').map(value => value.trim());
    if (!archives.includes(address.toLowerCase())) throw new HttpError(409, 'Registre du passeport incompatible.');
    const archive = new Contract(address, ['function getVehicleInfo(bytes32) view returns(bool exists,uint256 lastMileage,uint256 recordCount,bytes32 plateCommitment)'], provider);
    return jsonFields(await archive.getVehicleInfo(vehicleId));
  });
}

export function getMaintenanceRecord(vehicleId, index) {
  return read(async contract => jsonFields(await contract.getMaintenanceRecord(vehicleId, index)));
}

export function getContractEvents(eventName = '*', fromBlock = 0, toBlock = 'latest') {
  return read(async contract => {
    if (eventName !== '*' && !contract.interface.hasEvent(eventName)) throw new HttpError(400, 'Événement inconnu.');
    const logs = await contract.queryFilter(eventName, fromBlock, toBlock);
    if (logs.some(log => log.error)) throw new HttpError(503, 'Un événement du registre est illisible avec cette ABI.');
    return logs.filter(log => log.args).map(log => ({
      name: log.eventName, args: jsonFields(log.args), blockNumber: log.blockNumber,
      blockHash: log.blockHash, transactionHash: log.transactionHash, logIndex: log.index,
    }));
  });
}

export function getTransactionEvents(transactionHash) {
  return read(async (contract, provider) => {
    const receipt = await provider.getTransactionReceipt(transactionHash);
    if (!receipt) throw new HttpError(422, 'Transaction inconnue ou en attente de confirmation.');
    if (receipt.status !== 1) throw new HttpError(422, 'La transaction a échoué.');
    return receipt.logs.filter(log => !log.removed && log.address === contract.target)
      .map(log => contract.interface.parseLog(log)).filter(Boolean);
  });
}
