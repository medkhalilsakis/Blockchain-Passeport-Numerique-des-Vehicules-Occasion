import { Contract, FetchRequest, getAddress, isAddress, JsonRpcProvider } from 'ethers'
import artifact from '../contracts/VehicleRegistry.json'
import { connectWallet, HARDHAT_CHAIN_ID, walletError } from './walletService.js'

let readProvider

export function getReadProvider() {
  if (!readProvider) {
    const url = import.meta.env.VITE_RPC_URL
    if (!url) throw new Error('VITE_RPC_URL doit désigner le nœud Ethereum local.')
    const request = new FetchRequest(url)
    request.timeout = 10000
    readProvider = new JsonRpcProvider(request, HARDHAT_CHAIN_ID, { staticNetwork: true, cacheTimeout: -1 })
  }
  return readProvider
}

async function registry(provider, signer, historicalAddress) {
  const configured = import.meta.env.VITE_CONTRACT_ADDRESS
  if (!isAddress(configured)) throw new Error('VITE_CONTRACT_ADDRESS doit contenir l’adresse du registre déployé.')
  const legacy = historicalAddress && getAddress(historicalAddress) !== getAddress(configured)
  const firstRegistry = legacy && historicalAddress.toLowerCase() === import.meta.env.VITE_LEGACY_CONTRACT_ADDRESS?.toLowerCase()
  const archives = (import.meta.env.VITE_PLATE_REGISTRY_ARCHIVES ?? '').toLowerCase().split(',').map(value => value.trim())
  if (legacy && (signer || (!firstRegistry && !archives.includes(historicalAddress.toLowerCase())))) throw new Error('Registre historique inconnu.')
  const address = getAddress(legacy ? historicalAddress : configured)
  if (Number(BigInt(await provider.send('eth_chainId', []))) !== HARDHAT_CHAIN_ID) {
    throw new Error('Le registre AutoTrust est configuré pour Hardhat Local (31337).')
  }
  if (await provider.getCode(address) === '0x') throw new Error('Aucun contrat déployé à VITE_CONTRACT_ADDRESS.')
  const abi = firstRegistry ? [
    ...artifact.abi.filter(entry => !['getVehicleInfo', 'VehicleRegistered'].includes(entry.name)),
    'function getVehicleInfo(bytes32) view returns(bool exists,uint256 lastMileage,uint256 recordCount)',
    'event VehicleRegistered(bytes32 indexed vehicleId,address indexed registeredBy,uint256 timestamp)',
  ] : artifact.abi
  return new Contract(address, abi, signer ?? provider)
}

async function withRegistry(operation, historicalAddress) {
  try {
    const provider = getReadProvider()
    const contract = await registry(provider, null, historicalAddress)
    return await operation(contract, provider)
  } catch (error) {
    if (error instanceof TypeError || error.code === 'ECONNREFUSED') {
      throw new Error('Impossible de joindre le nœud Ethereum indiqué par VITE_RPC_URL.', { cause: error })
    }
    throw walletError(error)
  }
}

function read(method, ...args) {
  return withRegistry(contract => contract[method](...args))
}

export function getRegistryHead() {
  return withRegistry(async (_contract, provider) => {
    const block = await provider.getBlock('latest')
    return { chainId: HARDHAT_CHAIN_ID, blockNumber: block.number, blockHash: block.hash }
  })
}

export function countAuthorizedGarages(blockNumber, signal) {
  return withRegistry(async (contract, provider) => {
    const grant = contract.interface.getEvent('GarageAuthorized').topicHash
    const revoke = contract.interface.getEvent('GarageRevoked').topicHash
    let count = 0
    // Le contrat émet un seul événement à chaque changement effectif d’autorisation.
    for (let from = 0; from <= blockNumber; from += 2000) {
      signal?.throwIfAborted()
      const logs = await provider.getLogs({
        address: contract.target, fromBlock: from, toBlock: Math.min(from + 1999, blockNumber),
        topics: [[grant, revoke]],
      })
      for (const log of logs) count += log.topics[0] === grant ? 1 : -1
    }
    return count
  })
}

async function pendingNonce(walletProvider, address) {
  return withRegistry(async (contract, rpc) => {
    // Deux instances Hardhat peuvent avoir le même chain ID et la même adresse de contrat.
    const head = await rpc.getBlock('latest')
    if (!head?.hash) throw new Error('Le dernier bloc Hardhat est indisponible. Réessayez.')
    const height = '0x' + head.number.toString(16)
    // Certains portefeuilles mettent brièvement en cache le bloc demandé par numéro.
    // Garder le même bloc de référence pendant les nouvelles lectures.
    for (let attempt = 0; attempt < 3; attempt++) {
      const latest = await walletProvider.send('eth_getBlockByNumber', ['latest', false])
      const block = latest?.number === height ? latest :
        await walletProvider.send('eth_getBlockByNumber', [height, false])
      if (block?.hash === head.hash) break
      if (attempt === 2) {
        // Vérifier le bloc canonique directement auprès du RPC du portefeuille.
        const call = { to: contract.target, data: contract.interface.encodeFunctionData('admin') }
        const at = { blockHash: head.hash, requireCanonical: true }
        const reference = await rpc.send('eth_call', [call, at])
        let proof
        try { proof = await walletProvider.send('eth_call', [call, at]) } catch { /* Bloc inconnu ou méthode indisponible. */ }
        if (reference !== '0x' && proof === reference) break
        throw new Error('Réseau non confirmé au bloc ' + head.number + '. Hardhat : ' + head.hash + ' · MetaMask : ' + (block?.hash ?? 'bloc indisponible') + '. RPC AutoTrust : ' + new URL(import.meta.env.VITE_RPC_URL).origin)
      }
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    return rpc.getTransactionCount(address, 'pending')
  })
}

const signingAccounts = new Set()
const signingInProgress = 'Une transaction AutoTrust attend déjà la réponse de ce portefeuille. Terminez-la puis réessayez.'

async function withSigningLock(address, send) {
  if (signingAccounts.has(address)) throw new Error(signingInProgress)
  signingAccounts.add(address)
  try {
    const locks = globalThis.navigator?.locks
    if (!locks) return await send()
    return await locks.request(`autotrust.tx.${HARDHAT_CHAIN_ID}.${address}`, { ifAvailable: true }, lock => {
      if (!lock) throw new Error(signingInProgress)
      return send()
    })
  } finally {
    signingAccounts.delete(address)
  }
}

async function write(method, args, expectedSigner, { onSubmitted, onSignatureRequest } = {}) {
  try {
    const { address, signer, provider } = await connectWallet()
    if (expectedSigner && address !== getAddress(expectedSigner)) {
      throw new Error('Sélectionnez dans MetaMask le portefeuille connecté à AutoTrust.')
    }
    const transaction = await withSigningLock(address, async () => {
      const contract = await registry(provider, signer)
      const nonce = await pendingNonce(provider, address)
      onSignatureRequest?.(`Nonce demandé par Hardhat : ${nonce}. Si MetaMask affiche une autre valeur, ouvrez « Afficher les détails avancés » et saisissez ${nonce} dans « Nonce personnalisé » avant de confirmer.`)
      return contract[method](...args, { chainId: HARDHAT_CHAIN_ID, nonce })
    })
    onSubmitted?.(transaction)
    const receipt = await transaction.wait(1, method === 'addMaintenance' ? 60_000 : undefined)
    if (receipt?.status !== 1) throw new Error('La transaction ne dispose pas d’un reçu de succès.')
    return receipt
  } catch (error) {
    if (error.code === 'TRANSACTION_REPLACED') {
      if (error.reason === 'repriced' && !error.cancelled && error.receipt?.status === 1) return error.receipt
      throw new Error('La transaction initiale a été annulée ou remplacée.', { cause: error })
    }
    throw walletError(error)
  }
}

export const getVehicleInfo = vehicleId => read('getVehicleInfo', vehicleId)
export const getMaintenanceCount = vehicleId => read('getMaintenanceCount', vehicleId)
export const getMaintenanceRecord = (vehicleId, index) => read('getMaintenanceRecord', vehicleId, index)

export function getPassportHistory(vehicleId, signal, contractAddress) {
  return withRegistry(async (contract, provider) => {
    const block = await provider.getBlock('latest')
    const at = { blockTag: block.number }
    signal.throwIfAborted()
    const info = await contract.getVehicleInfo(vehicleId, at)
    if (!info.exists) return null
    const count = await contract.getMaintenanceCount(vehicleId, at)
    if (count !== info.recordCount) throw new Error('Nombre d’interventions incohérent dans le registre.')
    const records = []
    for (let index = 0n; index < count;) {
      signal.throwIfAborted()
      const batch = []
      while (batch.length < 12 && index < count) {
        batch.push(contract.getMaintenanceRecord(vehicleId, index++, at))
      }
      records.push(...await Promise.all(batch))
    }
    signal.throwIfAborted()
    if ((await provider.getBlock(block.number))?.hash !== block.hash) {
      throw new Error('Le bloc consulté a changé. Actualisez le passeport.')
    }
    return { lastMileage: info.lastMileage, count, records, address: contract.target,
      chainId: HARDHAT_CHAIN_ID, blockNumber: block.number, blockHash: block.hash, blockTimestamp: block.timestamp }
  }, contractAddress)
}

export function getPassportEvents(vehicleId, snapshot, signal) {
  return withRegistry(async (contract, provider) => {
    const topics = ['VehicleRegistered', 'MaintenanceAdded'].map(name => contract.interface.getEvent(name).topicHash)
    const batches = []
    for (let end = snapshot.blockNumber; end >= 0; end -= 2000) {
      signal.throwIfAborted()
      const logs = await provider.getLogs({ address: contract.target, topics: [topics, vehicleId],
        fromBlock: Math.max(0, end - 1999), toBlock: end })
      batches.push(logs)
      if (logs.some(log => log.topics[0] === topics[0])) break
    }
    if ((await provider.getBlock(snapshot.blockNumber))?.hash !== snapshot.blockHash) {
      throw new Error('Le bloc consulté a changé. Actualisez le passeport.')
    }
    return batches.reverse().flat().map(log => {
      const event = contract.interface.parseLog(log)
      return { name: event.name, args: event.args, hash: log.transactionHash, index: log.index,
        block: log.blockNumber }
    }).sort((a, b) => a.block - b.block || a.index - b.index)
  }, snapshot.address)
}
export const isAuthorizedGarage = address => read('authorizedGarages', address)
export const getVehicleOwner = id => read('getVehicleOwner', id)
export const getOwnedVehicles = owner => read('getOwnedVehicles', owner)
export const hasVehiclePermission = (id, garage) => read('isGarageAuthorizedForVehicle', id, garage)
export const changeVehiclePermission = (grant, id, garage, owner, callbacks) =>
  write(grant ? 'authorizeGarageForVehicle' : 'revokeGarageForVehicle', [id, garage], owner, callbacks)

// Les événements donnent les candidats. L’état au même bloc détermine les droits effectifs.
async function effectiveEntries(filter, field, allowed) {
  return withRegistry(async (contract, provider) => {
    const head = await provider.getBlockNumber()
    const candidates = new Set()
    for (let from = 0; from <= head; from += 2000) {
      const logs = await contract.queryFilter(filter(contract), from, Math.min(head, from + 1999))
      for (const log of logs) candidates.add(log.args[field])
    }
    const result = []
    for (const value of candidates) {
      if (await allowed(contract, value, { blockTag: head })) result.push(value)
    }
    return result
  })
}
export const listApprovedGarages = () => effectiveEntries(c => c.filters.GarageAuthorized(), 'garage',
  (c, garage, at) => c.authorizedGarages(garage, at))
export const listGarageVehicles = garage => effectiveEntries(c => c.filters.VehicleGarageAuthorized(null, garage), 'vehicleId',
  (c, id, at) => c.isGarageAuthorizedForVehicle(id, garage, at))
export const getAdminAddress = () => read('admin')
export const registerVehicle = (vehicleId, commitment, owner, admin, onSubmitted, onSignatureRequest) =>
  write('registerVehicle', [vehicleId, commitment, owner], admin, { onSubmitted, onSignatureRequest })
export function recoverVehicleRegistration(vehicleId, commitment, transactionHash) {
  return withRegistry(async (contract, provider) => {
    const receipt = transactionHash ? await provider.getTransactionReceipt(transactionHash) : null
    if (receipt?.status === 1) {
      const topicHash = contract.interface.getEvent('VehicleRegistered').topicHash
      if (receipt.logs.some(log => log.address === contract.target && log.topics[0] === topicHash && log.topics[1] === vehicleId && log.topics[2] === commitment)) {
        return { hash: receipt.hash }
      }
    }
    // Retrouve également une transaction accélérée dans MetaMask, dont le hash a changé.
    const topic = contract.filters.VehicleRegistered(vehicleId, commitment)
    const head = await provider.getBlockNumber()
    for (let end = head; end >= 0; end -= 2000) {
      const logs = await contract.queryFilter(topic, Math.max(0, end - 1999), end)
      if (logs.length) {
        const mined = await provider.getTransactionReceipt(logs[0].transactionHash)
        if (!mined) return { pending: true }
        if (mined.status === 1 && mined.to === contract.target && mined.blockHash === logs[0].blockHash) return { hash: mined.hash }
        return { failed: true }
      }
    }
    if (receipt) return { failed: true }
    if (transactionHash && await provider.getTransaction(transactionHash)) return { pending: true }
    return null
  })
}
export const authorizeGarage = (address, admin, onSignatureRequest) => write('authorizeGarage', [address], admin, { onSignatureRequest })
export const revokeGarage = (address, admin, onSignatureRequest) => write('revokeGarage', [address], admin, { onSignatureRequest })
export const addMaintenance = (vehicleId, mileage, maintenanceType, detailsHash, garage, onSubmitted, onSignatureRequest) =>
  write('addMaintenance', [vehicleId, mileage, maintenanceType, detailsHash], garage, { onSubmitted, onSignatureRequest })

function maintenanceEventIndex(contract, receipt, job) {
  for (const log of receipt.logs) {
    if (log.removed || log.transactionHash !== receipt.hash || log.address !== contract.target) continue
    const event = contract.interface.parseLog(log)
    if (event?.name === 'MaintenanceAdded' && event.args.vehicleId === job.vehicleId &&
        event.args.garage === job.garage && event.args.detailsHash === job.documentHash &&
        event.args.mileage === BigInt(job.mileage) && Number(event.args.maintenanceType) === job.maintenanceType) return log.index
  }
  return null
}

export function recoverMaintenance(job) {
  return withRegistry(async (contract, provider) => {
    const original = job.submittedHash ?? job.transactionHash
    async function inspect(hash) {
      const receipt = await provider.getTransactionReceipt(hash)
      if (!receipt) return null
      if (receipt.hash !== hash || (await provider.getBlock(receipt.blockNumber))?.hash !== receipt.blockHash) return { outcome: 'unknown' }
      if (receipt.from !== job.garage || receipt.to !== contract.target) return { outcome: 'mismatch' }
      if (hash !== original) {
        const tx = await provider.getTransaction(hash)
        const data = contract.interface.encodeFunctionData('addMaintenance', [job.vehicleId, BigInt(job.mileage), job.maintenanceType, job.documentHash])
        if (!tx || tx.nonce !== job.nonce || tx.data !== data) return { outcome: 'mismatch' }
      }
      if (receipt.status === 0) return { outcome: 'failed', transactionHash: hash, blockNumber: receipt.blockNumber }
      if (receipt.status !== 1) return { outcome: 'unknown' }
      const logIndex = maintenanceEventIndex(contract, receipt, job)
      if (logIndex == null) return { outcome: 'mismatch' }
      return { outcome: 'confirmed', transactionHash: hash, logIndex, blockNumber: receipt.blockNumber }
    }
    const direct = await inspect(original)
    if (direct) return direct
    if (job.transactionHash !== original) {
      const replacement = await inspect(job.transactionHash)
      if (replacement) return replacement
    }
    const tx = await provider.getTransaction(original)
    if (tx) return { outcome: tx.blockNumber == null ? 'pending' : 'unknown' }
    // Un nonce peut être réutilisé après un redémarrage de Hardhat.
    if (!Number.isSafeInteger(job.nonce) || !job.fromBlockHash ||
        (await provider.getBlock(job.fromBlock))?.hash !== job.fromBlockHash) return { outcome: 'missing' }
    const head = await provider.getBlockNumber()
    if (await provider.getTransactionCount(job.garage, head) <= job.nonce) return { outcome: 'missing' }
    // Une accélération a un autre hash. Relier son reçu à la même demande signée.
    const filter = contract.filters.MaintenanceAdded(job.vehicleId, null, job.garage)
    for (let from = job.fromBlock + 1; from <= head; from += 2000) {
      const logs = await contract.queryFilter(filter, from, Math.min(from + 1999, head))
      for (const log of logs) {
        if (log.args.detailsHash !== job.documentHash) continue
        const tx = await log.getTransaction()
        if (tx?.nonce === job.nonce) return await inspect(log.transactionHash) ?? { outcome: 'unknown' }
      }
    }
    return { outcome: 'superseded' }
  })
}
