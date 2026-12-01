import { isHexString } from 'ethers'
import api, { getToken } from './api.js'
import { getVehicleOwner, recoverVehicleRegistration, registerVehicle } from './contractService.js'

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
      if (saved?.requestId && typeof saved.registrationNumber === 'string' && typeof saved.brand === 'string' &&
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
  const { record, step } = registrationState(key)
  if (!step && (record?.saved || !record?.transactionHash)) publish(key, null)
}

export async function submitVehicle(key, admin, metadata, ownerProfile) {
  const previous = registrationState(key)
  if (previous.step || previous.record?.saved) return
  const token = getToken()
  let record = previous.record
  try {
    if (!token) throw new Error('Reconnectez le portefeuille administrateur.')
    if (!record?.reservationId) {
      const sameInput = record && Object.keys(metadata).every(key => record[key] === metadata[key])
      record = { ...metadata, requestId: sameInput ? record.requestId : crypto.randomUUID() }
      publish(key, record, 'Réservation de la matricule…')
      const { registrationNumber, brand, model, year, additionalInfo } = record
      const { data } = await api.post('/vehicles/reservations', { registrationNumber, brand, model, year, additionalInfo, ownerProfile },
        { headers: { 'Idempotency-Key': record.requestId } })
      if (data.status !== 'pending' || !isHexString(data.vehicleId, 32) || !isHexString(data.plateCommitment, 32)) throw new Error('Réservation invalide.')
      record = { ...record, ...data }
      publish(key, record, 'Vérification du registre Ethereum…')
    }
    if (!record.confirmed) {
      const recovery = await recoverVehicleRegistration(record.vehicleId, record.plateCommitment, record.transactionHash)
      if (recovery?.pending) throw new Error('La transaction attend encore sa confirmation. Réessayez dans quelques instants.')
      if (recovery?.hash) {
        if ((await getVehicleOwner(record.vehicleId)).toLowerCase() !== record.owner.toLowerCase()) throw new Error('Le propriétaire inscrit diffère de celui du formulaire.')
        record = { ...record, transactionHash: recovery.hash, confirmed: true }
      }
      else if (record.transactionHash) {
        record = { ...record, transactionHash: null }
        throw new Error(recovery?.failed ? 'La transaction n’a pas enregistré ce véhicule. Vous pouvez réessayer avec le même identifiant.'
          : 'Transaction introuvable. Vérifiez son état dans MetaMask avant de relancer l’enregistrement avec le même identifiant.')
      }
    }
    if (!record.confirmed) {
      if (Date.now() / 1000 >= record.expiresAt) {
        record = { ...record, reservationId: null, requestId: crypto.randomUUID() }
        throw new Error('Réservation expirée. Validez à nouveau pour la renouveler.')
      }
      if (getToken() !== token) throw new Error('Reconnectez le portefeuille administrateur.')
      publish(key, record, 'Confirmez la transaction dans MetaMask…')
      const receipt = await registerVehicle(record.vehicleId, record.plateCommitment, record.owner, admin, transaction => {
        record = { ...record, transactionHash: transaction.hash }
        publish(key, record, 'Transaction envoyée. En attente de confirmation Ethereum…')
      }, message => publish(key, record, message))
      record = { ...record, transactionHash: receipt.hash, confirmed: true }
    }
    publish(key, record, 'Transaction confirmée. Enregistrement de la fiche dans AutoTrust…')
    if (getToken() !== token) throw new Error('Reconnectez le portefeuille pour terminer l’enregistrement de la fiche.')
    const { data } = await api.post(`/vehicles/reservations/${record.reservationId}/confirm`, { transactionHash: record.transactionHash })
    if (data.status !== 'confirmed' || data.vehicleId !== record.vehicleId || data.transactionHash !== record.transactionHash) throw new Error('Confirmation du passeport incohérente.')
    publish(key, { ...record, publicId: data.public_id, saved: true })
  } catch (error) {
    if (error.response?.status === 410) record = { ...record, requestId: crypto.randomUUID(), reservationId: null, confirmed: false, transactionHash: null }
    publish(key, record, '', error.message || 'Impossible de terminer l’enregistrement.')
  }
}
