import { Contract, FetchRequest, getAddress, isAddress, isHexString, JsonRpcProvider } from 'ethers'
import artifact from '../contracts/VehicleRegistry.json'
import { assertWalletBlock, connectWallet, hardhatRpcUrl, HARDHAT_CHAIN_ID, walletError } from './walletService.js'

let readProvider

export function getReadProvider() {
  if (!readProvider) {
    const request = new FetchRequest(hardhatRpcUrl())
    request.timeout = 10000
    readProvider = new JsonRpcProvider(request, HARDHAT_CHAIN_ID, { staticNetwork: true, cacheTimeout: -1 })
  }
  return readProvider
}

async function registry(provider, signer, historicalAddress) {
  const configured = import.meta.env.VITE_CONTRACT_ADDRESS
  if (!isAddress(configured)) throw new Error('VITE_CONTRACT_ADDRESS doit contenir l’adresse du registre déployé.')
  const legacy = historicalAddress && getAddress(historicalAddress) !== getAddress(configured)
  let plateRegistry = false
  if (legacy) {
    if (signer) throw new Error('Registre historique en lecture seule.')
    const active = new Contract(configured, artifact.abi, provider)
    try {
      const seen=new Set()
      let source=await active.sourceRegistry()
      while (BigInt(source)!==0n && !seen.has(source)) {
        if (source===getAddress(historicalAddress)) {plateRegistry=true;break}
        seen.add(source)
        source=await active.attach(source).sourceRegistry()
      }
    }
    catch (error) { if (!['CALL_EXCEPTION', 'BAD_DATA'].includes(error.code)) throw error }
    if (!plateRegistry && historicalAddress.toLowerCase() !== import.meta.env.VITE_LEGACY_CONTRACT_ADDRESS?.toLowerCase()) throw new Error('Registre historique inconnu.')
  }
  const address = getAddress(legacy ? historicalAddress : configured)
  if (Number(BigInt(await provider.send('eth_chainId', []))) !== HARDHAT_CHAIN_ID) {
    throw new Error(`Le registre AutoTrust est configuré pour la chaîne ${HARDHAT_CHAIN_ID}.`)
  }
  if (await provider.getCode(address) === '0x') throw new Error('Aucun contrat déployé à VITE_CONTRACT_ADDRESS.')
  const baseAbi = [...artifact.abi,
    'event MaintenanceAdded(bytes32 indexed vehicleId,uint256 mileage,address indexed garage,uint256 timestamp,uint8 maintenanceType,bytes32 detailsHash)',
    'event OwnershipProposed(bytes32 indexed vehicleId,address indexed proposedOwner,uint256 timestamp)',
  ]
  const abi = legacy && !plateRegistry ? [
    ...baseAbi.filter(entry => !['getVehicleInfo', 'VehicleRegistered'].includes(entry.name)),
    'function getVehicleInfo(bytes32) view returns(bool exists,uint256 lastMileage,uint256 recordCount)',
    'event VehicleRegistered(bytes32 indexed vehicleId,address indexed registeredBy,uint256 timestamp)',
  ] : baseAbi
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

export function checkRegistrationNetwork(status, admin, { useMetaMask = true } = {}) {
  return withRegistry(async (contract, rpc) => {
    if (status?.connected !== true || !Number.isSafeInteger(status.blockNumber) || status.blockNumber < 0 || !isHexString(status.blockHash, 32)) {
      throw new Error('Le backend doit fournir un bloc vérifiable sur /api/v1/blockchain/status. Redémarrez l’API mise à jour.')
    }
    if (status.chainId !== HARDHAT_CHAIN_ID || !isAddress(status.contractAddress) || getAddress(status.contractAddress) !== contract.target ||
        (await rpc.getBlock(status.blockNumber))?.hash !== status.blockHash) {
      throw new Error(`Le backend et le frontend ne confirment pas le même registre au bloc ${status.blockNumber}. Vérifiez RPC_URL, VITE_RPC_URL (${hardhatRpcUrl()}) et les adresses du contrat.`)
    }
    if (await contract.admin({ blockTag: status.blockNumber }) !== getAddress(admin)) throw new Error('Le portefeuille connecté n’est pas administrateur du registre AutoTrust.')
    if (!useMetaMask) return
    const { address, provider } = await connectWallet()
    if (address !== getAddress(admin)) throw new Error('Sélectionnez le portefeuille administrateur dans MetaMask.')
    await assertWalletBlock(provider, status.blockNumber, status.blockHash, contract.target)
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
      const nonce = await withRegistry(async (contract, rpc) => {
        const head = await rpc.getBlock('latest')
        if (!head?.hash) throw new Error('Dernier bloc AutoTrust indisponible.')
        await assertWalletBlock(provider, head.number, head.hash, contract.target)
        return rpc.getTransactionCount(address, 'pending')
      })
      const contract = await registry(provider, signer)
      if (['registerVehicle', 'assignVehicleOwner'].includes(method) && await contract.registryVersion() !== 7n)
        throw new Error('Activez le registre v7 pour rattacher directement un propriétaire.')
      onSignatureRequest?.(`Nonce demandé par Hardhat : ${nonce}. Si MetaMask affiche une autre valeur, ouvrez « Afficher les détails avancés » et saisissez ${nonce} dans « Nonce personnalisé » avant de confirmer.`)
      return contract[method](...args, { chainId: HARDHAT_CHAIN_ID, nonce })
    })
    onSubmitted?.(transaction)
    let mined
    try { mined = await transaction.wait(1, 60_000) }
    catch (error) {
      if (error.code !== 'TRANSACTION_REPLACED' || error.reason !== 'repriced' || error.cancelled) throw error
      mined = error.receipt
    }
    return await withRegistry(async (contract,rpc) => {
      const receipt = await rpc.getTransactionReceipt(mined.hash)
      const tx = await rpc.getTransaction(mined.hash)
      const eventName = {registerVehicle:'VehicleRegistered',assignVehicleOwner:'OwnershipAssigned',
        authorizeGarage:'GarageAuthorized',revokeGarage:'GarageRevoked',submitMaintenance:'MaintenanceSubmitted',
        expireMaintenance:'MaintenanceExpired'}[method]
      if (receipt?.status !== 1 || receipt.to !== contract.target || receipt.from !== address ||
          (await rpc.getBlock(receipt.blockNumber))?.hash !== receipt.blockHash ||
          tx?.data !== contract.interface.encodeFunctionData(method,args) ||
          !receipt.logs.some(log => !log.removed && log.address === contract.target && contract.interface.parseLog(log)?.name === eventName))
        throw new Error('Le registre AutoTrust ne confirme pas la transaction attendue.')
      return receipt
    })
  } catch (error) {
    if (error.code === 'TRANSACTION_REPLACED') {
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
    let recordReader = contract
    try { await contract.registryVersion(at) } catch (error) {
      if (!['BAD_DATA','CALL_EXCEPTION'].includes(error.code)) throw error
      recordReader = new Contract(contract.target,['function getMaintenanceRecord(bytes32,uint256) view returns(tuple(uint256 mileage,uint256 timestamp,address garage,uint8 maintenanceType,bytes32 detailsHash))'],provider)
    }
    const records = []
    for (let index = 0n; index < count;) {
      signal.throwIfAborted()
      const batch = []
      while (batch.length < 12 && index < count) {
        batch.push(recordReader.getMaintenanceRecord(vehicleId, index++, at))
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

async function passportLogs(contract, provider, vehicleId, blockNumber, signal) {
  const topics = ['VehicleRegistered', 'MaintenanceAdded', 'MaintenanceSubmitted', 'MaintenanceApproved', 'MaintenanceRejected', 'MaintenanceExpired'].map(name => contract.interface.getEvent(name).topicHash)
  const batches = []
  for (let end = blockNumber; end >= 0; end -= 2000) {
    signal.throwIfAborted()
    const logs = await provider.getLogs({ address: contract.target, topics: [topics, vehicleId],
      fromBlock: Math.max(0, end - 1999), toBlock: end })
    batches.push(logs)
    if (logs.some(log => log.topics[0] === topics[0])) break
  }
  return batches.reverse().flat().map(log => {
    const event = contract.interface.parseLog(log)
    return { name: event.name, args: event.args, hash: log.transactionHash, index: log.index, block: log.blockNumber }
  }).sort((a, b) => a.block - b.block || a.index - b.index)
}

export function getPassportEvents(vehicleId, snapshot, signal, sourceRegistry) {
  return withRegistry(async (contract, provider) => {
    const at = {blockTag:snapshot.blockNumber}
    let current=await passportLogs(contract,provider,vehicleId,snapshot.blockNumber,signal)
    if (sourceRegistry) {
      let cursor=contract, limit=snapshot.count
      const visited=new Set()
      while (cursor.target!==getAddress(sourceRegistry)) {
        if (visited.has(cursor.target)) throw new Error('Boucle dans les registres sources.')
        visited.add(cursor.target)
        const inherited=await cursor.inheritedRecordCount(vehicleId,at)
        limit=limit<inherited?limit:inherited
        const source=await cursor.sourceRegistry(at)
        if (BigInt(source)===0n) throw new Error('Registre source introuvable.')
        cursor=contract.attach(source)
        const logs=await passportLogs(cursor,provider,vehicleId,snapshot.blockNumber,signal)
        let legacyIndex=0n
        current=[...logs.filter(e=>e.name==='VehicleRegistered' || (e.name==='MaintenanceAdded' ? legacyIndex++<limit : e.args.recordIndex<limit)),...current]
      }
    }
    if ((await provider.getBlock(snapshot.blockNumber))?.hash !== snapshot.blockHash) {
      throw new Error('Le bloc consulté a changé. Actualisez le passeport.')
    }
    return current
  }, snapshot.address)
}
export const isAuthorizedGarage = address => read('authorizedGarages', address)
export const getVehicleOwner = vehicleId => withRegistry(async contract => {
  try { return await contract.vehicleOwners(vehicleId) }
  catch (error) {
    if (error.code === 'BAD_DATA' || (error.code === 'CALL_EXCEPTION' && !error.reason)) {
      throw new Error('Le registre configuré ne répond pas à vehicleOwners. Vérifiez le déploiement de la version propriétaire.', { cause: error })
    }
    throw error
  }
})
export const assignVehicleOwner = (vehicleId, owner, admin) => write('assignVehicleOwner', [vehicleId, owner], admin)
export const registryVersion = () => read('registryVersion')
export const ownershipInfo = vehicleId => read('ownershipInfo',vehicleId)
export const expireMaintenance = (id,index,wallet) => write('expireMaintenance',[id,index],wallet)
export const getAdminAddress = () => read('admin')
export const registerVehicle = (vehicleId, commitment, owner, admin, onSubmitted, onSignatureRequest) =>
  write('registerVehicle', [vehicleId, commitment, owner], admin, { onSubmitted, onSignatureRequest })
export function recoverVehicleRegistration(vehicleId, commitment, owner, admin, transactionHash) {
  return withRegistry(async (contract, provider) => {
    const topic = contract.filters.VehicleRegistered(vehicleId, commitment, admin)
    const registered = await topic.getTopicFilter()
    const ownerTopics = await Promise.all(['OwnershipAssigned', 'OwnershipProposed'].map(name =>
      contract.filters[name](vehicleId, owner).getTopicFilter()))
    async function matches(receipt) {
      if (receipt?.status !== 1 || receipt.to !== contract.target || receipt.from !== getAddress(admin) ||
          (await provider.getBlock(receipt.blockNumber))?.hash !== receipt.blockHash) return false
      const hasTopics = topics => receipt.logs.some(log => !log.removed &&
        log.address === contract.target && topics.every((value, i) => log.topics[i] === value))
      return hasTopics(registered) && ownerTopics.some(hasTopics)
    }
    const receipt = transactionHash ? await provider.getTransactionReceipt(transactionHash) : null
    if (await matches(receipt)) return { hash: receipt.hash }
    // Le remplacement du hash pour accélération est vérifié sur le même registre.
    const head = await provider.getBlockNumber()
    for (let end = head; end >= 0; end -= 2000) {
      const logs = await contract.queryFilter(topic, Math.max(0, end - 1999), end)
      if (logs.length) {
        const mined = await provider.getTransactionReceipt(logs[0].transactionHash)
        if (!mined) return { pending: true }
        if (mined.blockHash === logs[0].blockHash && await matches(mined)) return { hash: mined.hash }
        return { failed: true }
      }
    }
    if (receipt) return { failed: true, reverted: receipt.status === 0 }
    if (transactionHash && await provider.getTransaction(transactionHash)) return { pending: true }
    return null
  })
}
export const authorizeGarage = (address, admin, onSignatureRequest, onSubmitted) => write('authorizeGarage', [address], admin, { onSignatureRequest, onSubmitted })
export const revokeGarage = (address, admin, onSignatureRequest, onSubmitted) => write('revokeGarage', [address], admin, { onSignatureRequest, onSubmitted })
export const declareMaintenance = (vehicleId, mileage, maintenanceType, detailsHash, garage, onSubmitted, onSignatureRequest) =>
  write('submitMaintenance', [vehicleId, mileage, maintenanceType, detailsHash], garage, { onSubmitted, onSignatureRequest })

function maintenanceEventIndex(contract, receipt, job) {
  for (const log of receipt.logs) {
    if (log.removed || log.transactionHash !== receipt.hash || log.address !== contract.target) continue
    const event = contract.interface.parseLog(log)
    if (event?.name === 'MaintenanceSubmitted' && event.args.vehicleId === job.vehicleId &&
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
      if (hash !== original || receipt.status === 1) {
        const tx = await provider.getTransaction(hash)
        if (!tx) return { outcome: 'mismatch' }
        const data = contract.interface.encodeFunctionData('submitMaintenance', [job.vehicleId, BigInt(job.mileage), job.maintenanceType, job.documentHash])
        if ((hash !== original && tx.nonce !== job.nonce) || tx.data !== data) return { outcome: 'mismatch' }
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
    const filter = contract.filters.MaintenanceSubmitted(job.vehicleId, null, job.garage)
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
