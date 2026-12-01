import { getAddress, isHexString, MaxUint256, sha256, ZeroAddress, ZeroHash } from 'ethers'
import api, { getToken } from './api.js'
import { getWalletAddress, getWalletChainId, HARDHAT_CHAIN_ID } from './walletService.js'
import { declareMaintenance, getRegistryHead, getVehicleInfo, registryVersion, ownershipInfo, isAuthorizedGarage, recoverMaintenance } from './contractService.js'
import { maintenanceTypes } from '../utils/maintenanceTypes.js'

const sessions = new Map()
const changes = new EventTarget()
const mimeTypes = ['application/pdf', 'image/jpeg', 'image/png']
export const bytes32 = value => isHexString(value, 32) && value !== ZeroHash

export function submissionState(key) {
  if (!sessions.has(key)) {
    let job = null
    try {
      const stored = JSON.parse(sessionStorage.getItem(key))
      if (bytes32(stored?.vehicleId) && bytes32(stored.documentHash) && stored.documentId &&
          /^\d+$/.test(stored.mileage) && /^\d+$/.test(stored.lastMileage) && /^\d+$/.test(stored.recordCount) &&
          Number.isInteger(stored.maintenanceType) && maintenanceTypes[stored.maintenanceType] &&
          typeof stored.description === 'string' && key.endsWith('.' + getAddress(stored.garage)) &&
          (!stored.transactionHash || bytes32(stored.transactionHash)) && (!stored.submittedHash || bytes32(stored.submittedHash))) {
        // Un reçu doit être relu sur le réseau après le rechargement de la page.
        job = { ...stored, logIndex: null, outcome: null, blockNumber: null, stage:stored.transactionHash ? 'SUBMITTED' : 'IDLE' }
      }
    } catch { /* Le formulaire reste utilisable sans stockage de session. */ }
    sessions.set(key, { job, busy: '', error: '' })
  }
  return sessions.get(key)
}
export function subscribeSubmission(fn) {
  changes.addEventListener('change', fn)
  return () => changes.removeEventListener('change', fn)
}
function publish(key, job, busy = '', error = '') {
  sessions.set(key, { job, busy, error })
  try {
    if (job) sessionStorage.setItem(key, JSON.stringify(job))
    else sessionStorage.removeItem(key)
  } catch { /* Le reçu reste en mémoire dans l’onglet. */ }
  changes.dispatchEvent(new Event('change'))
}

export function clearSubmission(key) {
  const { job, busy } = submissionState(key)
  if (!busy && (!job?.transactionHash || job.logIndex != null)) publish(key, null)
}

export function prepareMaintenanceRetry(key) {
  const { job, busy } = submissionState(key)
  if (busy || !['failed', 'superseded', 'mismatch', 'missing'].includes(job?.outcome)) return
  publish(key, { ...job, submittedHash: null, transactionHash: null, nonce: null, logIndex: null, blockNumber: null, outcome: null, stage:'IDLE' })
}

async function readReceipt(key, job, walletMessage = '') {
  const checking = { ...job, submittedHash: job.submittedHash ?? job.transactionHash, logIndex: null, blockNumber: null, outcome: null }
  publish(key, checking, 'Vérification du reçu sur Hardhat Local…')
  try {
    const result = await recoverMaintenance(checking)
    const stage = {confirmed:'CONFIRMED',failed:'REVERTED',mismatch:'FAILED',superseded:'FAILED'}[result.outcome] ?? 'SUBMITTED'
    publish(key, { ...checking, ...result, stage }, '', result.outcome === 'confirmed' ? '' : walletMessage)
  } catch (error) {
    publish(key, { ...checking, outcome: 'unknown',stage:'SUBMITTED' }, '', [walletMessage, error.message].filter(Boolean).join(' '))
  }
}

export function verifyMaintenanceReceipt(key) {
  const { job, busy } = submissionState(key)
  if (!busy && job?.transactionHash) return readReceipt(key, job)
}

export async function checkVehicle(garage, vehicleId) {
  if (!bytes32(vehicleId)) throw new Error('Le passeport doit contenir 0x suivi de 64 caractères hexadécimaux, avec une valeur non nulle.')
  if (!getToken()) throw new Error('Reconnectez votre portefeuille garage.')
  const [account, chain] = await Promise.all([getWalletAddress(), getWalletChainId()])
  if (account !== getAddress(garage)) throw new Error('Sélectionnez le portefeuille du garage connecté dans MetaMask.')
  if (chain !== HARDHAT_CHAIN_ID) throw new Error(`Sélectionnez Hardhat Local (${HARDHAT_CHAIN_ID}) dans MetaMask.`)
  if (!await isAuthorizedGarage(garage)) throw new Error('Ce garage n’est plus autorisé par le contrat.')
  const info = await getVehicleInfo(vehicleId)
  if (!info.exists) throw new Error('Ce véhicule est introuvable dans le registre.')
  if (![6n, 7n].includes(await registryVersion())) throw new Error('Activez un registre compatible avec les décisions du propriétaire.')
  const {owner,pendingIndexPlusOne} = await ownershipInfo(vehicleId)
  if (pendingIndexPlusOne > 0n) throw new Error('Une intervention attend déjà une décision pour ce véhicule.')
  if (owner === ZeroAddress) throw new Error('Le rattachement du propriétaire doit être terminé avant une intervention.')
  if (owner === account) throw new Error('Le propriétaire doit faire intervenir un autre portefeuille garage.')
  return { vehicleId, lastMileage: info.lastMileage.toString(), recordCount: info.recordCount.toString() }
}

export function validateWork(mileage, type, description, lastMileage) {
  if (!/^\d{1,78}$/.test(mileage) || BigInt(mileage) === 0n || BigInt(mileage) > MaxUint256) throw new Error('Saisissez un kilométrage entier positif valide.')
  if (BigInt(mileage) < BigInt(lastMileage)) throw new Error(`Le kilométrage doit être au moins égal au dernier relevé de ${BigInt(lastMileage).toLocaleString('fr-FR')} km.`)
  if (!Number.isInteger(type) || !maintenanceTypes[type]) throw new Error('Choisissez un type d’intervention.')
  if (!description.trim() || description.trim().length > 1000) throw new Error('Renseignez une description de 1 à 1 000 caractères.')
}

export async function inspectFile(file) {
  if (!file?.size || file.size > 5 * 1024 * 1024) throw new Error('Choisissez un fichier non vide de 5 Mio au maximum.')
  const data = new Uint8Array(await file.arrayBuffer())
  const prefix = data.slice(0, 8)
  let mime
  if (new TextDecoder().decode(data.slice(0, 5)) === '%PDF-') mime = mimeTypes[0]
  else if (prefix[0] === 255 && prefix[1] === 216 && prefix[2] === 255) mime = mimeTypes[1]
  else if ([137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => prefix[i] === v)) mime = mimeTypes[2]
  if (!mime || (file.type && file.type !== mime)) throw new Error('Le contenu doit correspondre à un PDF, un JPEG ou un PNG.')
  const typedFile = file.type ? file : new File([file], file.name, { type: mime })
  return { file: typedFile, hash: sha256(data) }
}

export async function uploadProof(key, garage, vehicle, work, proof) {
  if (submissionState(key).busy || submissionState(key).job) return
  publish(key, null, 'Transmission du justificatif…')
  try {
    const latest = await checkVehicle(garage, vehicle.vehicleId)
    validateWork(work.mileage, work.maintenanceType, work.description, latest.lastMileage)
    const body = new FormData()
    body.append('vehicleId', vehicle.vehicleId)
    body.append('description', work.description.trim())
    body.append('file', proof.file)
    const { data } = await api.post('/garage/maintenance', body)
    if (data?.vehicleId?.toLowerCase() !== vehicle.vehicleId || data.documentHash !== proof.hash ||
        !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(data.id) || data.status !== 'pending') {
      throw new Error('L’API n’a pas renvoyé un justificatif en attente correspondant à ce fichier.')
    }
    publish(key, { ...latest, public_id: vehicle.public_id, ...work, garage, documentId: data.id, documentHash: data.documentHash,
      filename: proof.file.name, stage:'IDLE', transactionHash: null, logIndex: null })
  } catch (error) {
    publish(key, null, '', error.message)
  }
}

export async function submitMaintenance(key, mileage) {
  let { job, busy } = submissionState(key)
  if (!job || busy || job.transactionHash) return
  const token = getToken()
  try {
    publish(key, job, 'Vérification du dernier relevé…')
    const latest = await checkVehicle(job.garage, job.vehicleId)
    job = { ...job, ...latest }
    validateWork(mileage, job.maintenanceType, job.description, latest.lastMileage)
    const { blockNumber, blockHash } = await getRegistryHead()
    job = { ...job, mileage: BigInt(mileage).toString(), fromBlock: blockNumber, fromBlockHash: blockHash }
    if (!token || getToken() !== token) throw new Error('La session a changé. Reconnectez votre portefeuille.')
    job = {...job,stage:'AWAITING_WALLET'}
    publish(key, job, 'Confirmez la transaction dans MetaMask…')
    const receipt = await declareMaintenance(job.vehicleId, BigInt(job.mileage), job.maintenanceType, job.documentHash, job.garage, tx => {
      job = { ...job, transactionHash: tx.hash, submittedHash: tx.hash, nonce: tx.nonce, stage:'SUBMITTED' }
      publish(key, job, 'Transaction envoyée. En attente du reçu Ethereum…')
    }, message => publish(key, job, message))
    await readReceipt(key, { ...job, transactionHash: receipt.hash })
  } catch (error) {
    const cause = error.cause ?? error
    const rpcData = cause.info?.error?.data ?? cause.data
    const reportedHash = cause.receipt?.hash ?? rpcData?.txHash ?? rpcData?.transactionHash ??
      rpcData?.originalError?.data?.txHash ?? cause.transactionHash
    if (!job.transactionHash && bytes32(reportedHash)) job = { ...job, transactionHash: reportedHash }
    if (job.transactionHash) return readReceipt(key, job, error.message)
    publish(key, {...job,stage:'FAILED'}, '', error.message || 'La demande Ethereum a échoué.')
  }
}
