import { isAddress, isHexString } from 'ethers'
import api from './api.js'

const pendingByScope = new Map()
const changes = new EventTarget()

export function getGarageReceipts(scope) {
  if (!pendingByScope.has(scope)) {
    let receipts = []
    try {
      const saved = JSON.parse(sessionStorage.getItem(scope))
      if (Array.isArray(saved)) receipts = saved.filter(item =>
        ['add', 'authorize', 'revoke', 'delete'].includes(item?.kind) && isAddress(item.walletAddress) &&
        isHexString(item.transactionHash, 32) && (item.kind !== 'add' || typeof item.name === 'string'))
    } catch { /* Les reçus restent accessibles en mémoire si le stockage est indisponible. */ }
    pendingByScope.set(scope, receipts)
  }
  return pendingByScope.get(scope)
}

export function subscribeGarageReceipts(listener) {
  changes.addEventListener('change', listener)
  return () => changes.removeEventListener('change', listener)
}

export function updateGarageReceipt(scope, receipt, keep) {
  const receipts = getGarageReceipts(scope).filter(item => item.transactionHash !== receipt.transactionHash)
  if (keep) receipts.push(receipt)
  pendingByScope.set(scope, receipts)
  try {
    if (receipts.length) sessionStorage.setItem(scope, JSON.stringify(receipts))
    else sessionStorage.removeItem(scope)
  } catch { /* La synchronisation avec l’API reste possible dans cet onglet. */ }
  changes.dispatchEvent(new Event('change'))
}

export async function synchronizeGarage({ kind, walletAddress, name, street, city, businessPhone, notes, transactionHash }) {
  if (kind === 'delete') {
    await api.delete(`/admin/garages/${walletAddress}`, { data: transactionHash ? { transactionHash } : undefined })
    return
  }
  let garage
  if (kind === 'revoke' || kind === 'authorize') {
    const response = await api.patch(`/garages/${walletAddress}/status`, { transactionHash })
    garage = response.data
  } else {
    try {
      const response = await api.post('/admin/garages', { name, walletAddress, street, city, businessPhone, notes, transactionHash })
      garage = response.data
    } catch (error) {
      // Une première écriture peut avoir abouti malgré la perte de sa réponse HTTP.
      if (error.response?.status !== 409 || error.response.data?.error !== 'Garage déjà enregistré.') throw error
      const { data } = await api.get('/garages')
      garage = data.find(item => item.walletAddress.toLowerCase() === walletAddress.toLowerCase())
      if (garage?.name !== name) throw error
      if (garage.status !== 'authorized') {
        const response = await api.patch(`/garages/${walletAddress}/status`, { transactionHash })
        garage = response.data
      }
    }
  }
  const expected = kind === 'revoke' ? 'revoked' : 'authorized'
  if (garage?.walletAddress?.toLowerCase() !== walletAddress.toLowerCase() || garage.status !== expected) {
    throw new Error('L’API n’a pas confirmé le statut attendu pour ce portefeuille.')
  }
}
