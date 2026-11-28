import { id, isHexString } from 'ethers'
import api, { getToken } from './api.js'
import { recoverVehicleRegistration, registerVehicle } from './contractService.js'

const sessions = new Map()
const changes = new EventTarget()

export function subscribeRegistration(listener) {
  changes.addEventListener('change', listener)
  return () => changes.removeEventListener('change', listener)
}

export function registrationState(key) {
  if (!sessions.has(key)) {
    let record = null
    try {
      const saved = JSON.parse(sessionStorage.getItem(key))
      if (isHexString(saved?.vehicleId, 32) && typeof saved.brand === 'string' &&
          typeof saved.model === 'string' && Number.isInteger(saved.year) &&
          (!saved.transactionHash || isHexString(saved.transactionHash, 32))) record = saved
    } catch { /* Un brouillon illisible peut être remplacé par une nouvelle saisie. */ }
    sessions.set(key, { record, step: '', error: '' })
  }
  return sessions.get(key)
}

function publish(key, record, step = '', error = '') {
  sessions.set(key, { record, step, error })
  try {
    if (record) sessionStorage.setItem(key, JSON.stringify(record))
    else sessionStorage.removeItem(key)
  } catch { /* La tentative reste disponible en mémoire dans cet onglet. */ }
  changes.dispatchEvent(new Event('change'))
}

export function startAnotherVehicle(key) {
  if (registrationState(key).record?.saved) publish(key, null)
}

async function saveMetadata(record) {
  const { vehicleId, brand, model, year, additionalInfo, transactionHash } = record
  const payload = { vehicleId, brand, model, year, additionalInfo, transactionHash }
  let vehicle
  try {
    vehicle = (await api.post('/vehicles', payload)).data
  } catch (error) {
    if (error.response?.status !== 409) throw error
    // La première écriture a pu aboutir avant la perte de sa réponse HTTP.
    vehicle = (await api.get(`/vehicles/${vehicleId}`)).data
  }
  if (!Object.entries(payload).every(([field, value]) => vehicle?.[field] === value)) {
    throw new Error('La fiche renvoyée par AutoTrust ne correspond pas à cet enregistrement.')
  }
}

export async function submitVehicle(key, admin, metadata) {
  const previous = registrationState(key)
  if (previous.step || previous.record?.saved) return
  const token = getToken()
  let record = previous.record
  try {
    if (!token) throw new Error('Reconnectez le portefeuille administrateur.')
    if (!record?.transactionHash) {
      record = { ...metadata, vehicleId: record?.vehicleId ?? id(crypto.randomUUID()) }
    }
    if (previous.record && !record.confirmed) {
      publish(key, record, 'Vérification du registre Ethereum…')
      const recovery = await recoverVehicleRegistration(record.vehicleId, record.transactionHash)
      if (recovery?.pending) throw new Error('La transaction attend encore sa confirmation. Réessayez dans quelques instants.')
      if (recovery?.hash) record = { ...record, transactionHash: recovery.hash, confirmed: true }
      else if (record.transactionHash) {
        record = { ...record, transactionHash: null }
        throw new Error(recovery?.failed ? 'La transaction n’a pas enregistré ce véhicule. Vous pouvez réessayer avec le même identifiant.'
          : 'Transaction introuvable. Vérifiez son état dans MetaMask avant de relancer l’enregistrement avec le même identifiant.')
      }
    }
    if (!record.confirmed) {
      publish(key, record, 'Confirmez la transaction dans MetaMask…')
      const receipt = await registerVehicle(record.vehicleId, admin, transaction => {
        record = { ...record, transactionHash: transaction.hash }
        publish(key, record, 'Transaction envoyée. En attente de confirmation Ethereum…')
      }, message => publish(key, record, message))
      record = { ...record, transactionHash: receipt.hash, confirmed: true }
    }
    publish(key, record, 'Transaction confirmée. Enregistrement de la fiche dans AutoTrust…')
    if (getToken() !== token) throw new Error('Reconnectez le portefeuille pour terminer l’enregistrement de la fiche.')
    await saveMetadata(record)
    publish(key, { ...record, saved: true })
  } catch (error) {
    publish(key, record, '', error.message || 'Impossible de terminer l’enregistrement.')
  }
}
