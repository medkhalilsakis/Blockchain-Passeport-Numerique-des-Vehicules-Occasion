import { Contract, FetchRequest, getAddress, JsonRpcProvider } from 'ethers';
import { chainId, registryAddress, rpcUrl } from '../config/env.js';
import { HttpError } from '../middleware/errorHandler.js';

const request = new FetchRequest(rpcUrl);
request.timeout = 5000;
const provider = new JsonRpcProvider(request, chainId, { staticNetwork: true, cacheTimeout: -1 });
const registry = new Contract(getAddress(registryAddress), [
  'function admin() view returns (address)',
  'function authorizedGarages(address) view returns (bool)',
  'event VehicleRegistered(bytes32 indexed vehicleId, address indexed registeredBy, uint256 timestamp)',
  'event GarageAuthorized(address indexed garage)',
  'event GarageRevoked(address indexed garage)',
], provider);

async function readRpc(promise) {
  try {
    return await promise;
  } catch {
    throw new HttpError(503, 'Lecture du registre impossible. Vérifiez le nœud et le déploiement.');
  }
}

async function checkNetwork() {
  const network = await readRpc(provider.send('eth_chainId', []));
  if (BigInt(network) !== BigInt(chainId)) throw new HttpError(503, 'Réseau Ethereum inattendu.');
}

export async function getRegistryAdmin() {
  await checkNetwork();
  return readRpc(registry.admin());
}

export async function findRegistryEvent(transactionHash, subject, names) {
  const receipt = await readRpc(provider.getTransactionReceipt(transactionHash));
  if (!receipt) throw new HttpError(422, 'Transaction inconnue ou en attente de confirmation.');
  if (receipt.status !== 1) throw new HttpError(422, 'La transaction a échoué.');

  // Un reçu peut contenir plusieurs changements pour le même garage.
  for (const log of [...receipt.logs].reverse()) {
    if (log.address !== registry.target || log.removed) continue;
    const event = registry.interface.parseLog(log);
    if (event && names.includes(event.name) && event.args[0] === subject) return event;
  }
  throw new HttpError(422, 'Événement attendu absent du registre pour cet identifiant.');
}

export async function getGarageSnapshot(walletAddress) {
  await checkNetwork();
  const block = await readRpc(provider.getBlockNumber());
  const authorized = await readRpc(registry.authorizedGarages(walletAddress, { blockTag: block }));
  return { block, status: authorized ? 'authorized' : 'revoked' };
}
