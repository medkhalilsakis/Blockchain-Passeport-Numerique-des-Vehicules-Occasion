import { isHexString } from 'ethers'
import api, { getToken } from './api.js'
import { checkRegistrationNetwork, recoverVehicleRegistration, registerVehicle } from './contractService.js'
import { configureHardhatNetwork, WalletBlockError } from './walletService.js'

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

function publish(key, record, step = '', error = '', walletIssue = null) {
  sessions.set(key, { record, step, error, walletIssue })
  try {
    if (record) { const copy={...record}; delete copy.owner; sessionStorage.setItem(key, JSON.stringify(copy)) }
    else sessionStorage.removeItem(key)
  } catch { /* La tentative reste disponible en mémoire dans cet onglet. */ }
  changes.dispatchEvent(new Event('change'))
}

export function startAnotherVehicle(key) {
  const { record, step } = registrationState(key)
  if (!step && (record?.saved || !record?.transactionHash)) publish(key, null)
}

export async function submitVehicle(key, admin, metadata, method = 'wallet') {
  const previous = registrationState(key)
  if (previous.step || previous.record?.saved) return
  const token = getToken()
  let record = previous.record
  let mismatch
  let settingsRequested = previous.walletIssue?.settingsRequested ?? false
  try {
    if (!token) throw new Error('Reconnectez le portefeuille administrateur.')
    if (!record?.reservationId) {
      const sameInput = record && ['registrationNumber', 'brand', 'model', 'year', 'additionalInfo'].every(key => record[key] === metadata[key]) &&
        record.ownerWallet?.toLowerCase() === metadata.owner.wallet.toLowerCase()
      record = { ...metadata, stage:'IDLE', ownerWallet: metadata.owner.wallet, requestId: sameInput ? record.requestId : crypto.randomUUID() }
    }
    const expired = record?.reservationId && Date.now() / 1000 >= record.expiresAt
    if (!record?.transactionHash && !record?.confirmed && !expired) {
      publish(key, record, 'Vérification du réseau de MetaMask…')
      const { data } = await api.get('/blockchain/status')
      try {
        await checkRegistrationNetwork(data, admin)
      } catch (error) {
        if (method !== 'configure-wallet' || !(error instanceof WalletBlockError)) throw error
        if (getToken() !== token) throw new Error('Reconnectez le portefeuille administrateur.', { cause: error })
        mismatch = error
        publish(key, record, 'Vérifiez l’URL RPC proposée dans MetaMask…')
        try {
          await configureHardhatNetwork()
        } catch (configError) {
          const cause = configError.cause ?? configError
          settingsRequested = ![4001, 'ACTION_REJECTED', -32002].includes(cause.code)
          throw configError
        }
        settingsRequested = true
        mismatch = null
        if (getToken() !== token) throw new Error('Reconnectez le portefeuille administrateur.', { cause: error })
        const fresh = await api.get('/blockchain/status')
        await checkRegistrationNetwork(fresh.data, admin)
      }
      if (getToken() !== token) throw new Error('Reconnectez le portefeuille administrateur.')
    }
    if (!record?.reservationId) {
      publish(key, record, 'Réservation de la matricule…')
      const { registrationNumber, brand, model, year, additionalInfo } = record
      const { data } = await api.post('/admin/vehicles/reservations', { registrationNumber, brand, model, year, additionalInfo, owner:metadata.owner, resumeMatching: true },
        { headers: { 'Idempotency-Key': record.requestId } })
      if (data.status !== 'pending' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(data.reservationId) ||
          !isHexString(data.vehicleId, 32) || !isHexString(data.plateCommitment, 32)) throw new Error('Réservation invalide.')
      record = { ...record, ...data }
      publish(key, record, 'Vérification du registre Ethereum…')
    }
    if (!record.confirmed) {
      const recovery = await recoverVehicleRegistration(record.vehicleId, record.plateCommitment, record.ownerWallet, admin, record.transactionHash)
      if (recovery?.pending) throw new Error('La transaction attend encore sa confirmation. Réessayez dans quelques instants.')
      if (recovery?.hash) record = { ...record, transactionHash: recovery.hash, stage:'CONFIRMED', confirmed: true }
      else if (recovery?.failed && !record.transactionHash) throw new Error('L’inscription trouvée ne correspond pas au propriétaire ou au reçu attendu.')
      else if (record.transactionHash) {
        record = { ...record, transactionHash: null, stage:recovery?.reverted ? 'REVERTED' : 'FAILED' }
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
      record = { ...record, stage:'AWAITING_WALLET' }
      publish(key, record, 'Confirmez la transaction dans MetaMask…')
      const receipt = await registerVehicle(record.vehicleId, record.plateCommitment, record.ownerWallet, admin, transaction => {
        record = { ...record, transactionHash: transaction.hash, stage:'SUBMITTED' }
        publish(key, record, 'Transaction envoyée. En attente de confirmation Ethereum…')
      }, message => publish(key, record, message))
      record = { ...record, transactionHash: receipt.hash }
      const proof = await recoverVehicleRegistration(record.vehicleId, record.plateCommitment, record.ownerWallet, admin, receipt.hash)
      if (!proof?.hash) throw new Error('Aucun reçu correspondant sur le nœud AutoTrust. Vérifiez la confirmation avant de poursuivre.')
      record = { ...record, transactionHash: proof.hash, confirmed: true, stage:'CONFIRMED' }
    }
    record = { ...record, stage:'SYNC_PENDING' }
    publish(key, record, 'Transaction confirmée. Enregistrement de la fiche dans AutoTrust…')
    if (getToken() !== token) throw new Error('Reconnectez le portefeuille pour terminer l’enregistrement de la fiche.')
    const { data } = await api.post(`/vehicles/reservations/${record.reservationId}/confirm`, { transactionHash: record.transactionHash })
    if (data.status !== 'confirmed' || data.vehicleId !== record.vehicleId || data.transactionHash !== record.transactionHash) throw new Error('Confirmation du passeport incohérente.')
    publish(key, { ...record, publicId: data.public_id, saved: true, stage:'INDEXED' })
  } catch (error) {
    if (error.response?.status === 410) record = { ...record, requestId: crypto.randomUUID(), reservationId: null, confirmed: false, transactionHash: null }
    if (record && !record.confirmed && !record.transactionHash && record.stage !== 'REVERTED') record = { ...record, stage:'FAILED' }
    if (error instanceof WalletBlockError) mismatch = error
    const walletIssue = mismatch && { blockNumber: mismatch.blockNumber, expectedHash: mismatch.expectedHash,
      observedHash: mismatch.observedHash, settingsRequested }
    publish(key, record, '', error.message || 'Impossible de terminer l’enregistrement.', walletIssue)
  }
}
