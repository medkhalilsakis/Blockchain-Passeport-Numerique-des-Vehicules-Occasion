import { getAddress, isHexString, MaxUint256, sha256, ZeroHash } from 'ethers'
import api, { getToken } from './api.js'
import { getWalletAddress, getWalletChainId, HARDHAT_CHAIN_ID } from './walletService.js'
import { addMaintenance, getRegistryHead, getVehicleInfo, isAuthorizedGarage, maintenanceEventIndex, recoverMaintenance } from './contractService.js'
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
          (!stored.transactionHash || (bytes32(stored.transactionHash) && Number.isSafeInteger(stored.nonce) && Number.isSafeInteger(stored.fromBlock)))) {
        // Un reçu doit être relu sur le réseau après le rechargement de la page.
        job = { ...stored, logIndex: null }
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

export async function checkVehicle(garage, vehicleId) {
  if (!bytes32(vehicleId)) throw new Error('Le passeport doit contenir 0x suivi de 64 caractères hexadécimaux, avec une valeur non nulle.')
  if (!getToken()) throw new Error('Reconnectez votre portefeuille garage.')
  const [account, chain] = await Promise.all([getWalletAddress(), getWalletChainId()])
  if (account !== getAddress(garage)) throw new Error('Sélectionnez le portefeuille du garage connecté dans MetaMask.')
  if (chain !== HARDHAT_CHAIN_ID) throw new Error('Sélectionnez Hardhat Local (31337) dans MetaMask.')
  if (!await isAuthorizedGarage(garage)) throw new Error('Ce garage n’est plus autorisé par le contrat.')
  const info = await getVehicleInfo(vehicleId)
  if (!info.exists) throw new Error('Ce véhicule est introuvable dans le registre.')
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
    const { data } = await api.post('/documents', body)
    if (data?.vehicleId?.toLowerCase() !== vehicle.vehicleId || data.documentHash !== proof.hash ||
        !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(data.id) || data.status !== 'pending') {
      throw new Error('L’API n’a pas renvoyé un justificatif en attente correspondant à ce fichier.')
    }
    publish(key, { ...latest, public_id: vehicle.public_id, ...work, garage, documentId: data.id, documentHash: data.documentHash,
      filename: proof.file.name, transactionHash: null, logIndex: null })
  } catch (error) {
    publish(key, null, '', error.message)
  }
}

export async function submitMaintenance(key, mileage) {
  let { job, busy } = submissionState(key)
  if (!job || busy || job.logIndex != null) return
  const token = getToken()
  try {
    let receipt
    if (job.transactionHash) {
      publish(key, job, 'Vérification du reçu Ethereum…')
      const result = await recoverMaintenance(job)
      if (result.failed) {
        job = { ...job, transactionHash: null, nonce: null }
        throw new Error('La transaction a échoué ou a été remplacée. Le justificatif est disponible pour une nouvelle signature.')
      }
      if (!result.receipt) throw new Error('La transaction attend son reçu. Vous pouvez vérifier de nouveau sans signer.')
      receipt = result.receipt
    } else {
      publish(key, job, 'Vérification du dernier relevé…')
      const latest = await checkVehicle(job.garage, job.vehicleId)
      job = { ...job, ...latest }
      validateWork(mileage, job.maintenanceType, job.description, latest.lastMileage)
      const { blockNumber } = await getRegistryHead()
      job = { ...job, mileage: BigInt(mileage).toString(), fromBlock: blockNumber }
      if (!token || getToken() !== token) throw new Error('La session a changé. Reconnectez votre portefeuille.')
      publish(key, job, 'Confirmez la transaction dans MetaMask…')
      receipt = await addMaintenance(job.vehicleId, BigInt(job.mileage), job.maintenanceType, job.documentHash, job.garage, tx => {
        job = { ...job, transactionHash: tx.hash, nonce: tx.nonce }
        publish(key, job, 'Transaction envoyée. En attente du reçu Ethereum…')
      }, message => publish(key, job, message))
    }
    const logIndex = maintenanceEventIndex(receipt, job)
    publish(key, { ...job, transactionHash: receipt.hash, logIndex })
  } catch (error) {
    if (error.cause?.receipt?.status === 0 || error.cause?.cancelled) job = { ...job, transactionHash: null, nonce: null }
    publish(key, job, '', error.message || 'La demande Ethereum a échoué.')
  }
}
