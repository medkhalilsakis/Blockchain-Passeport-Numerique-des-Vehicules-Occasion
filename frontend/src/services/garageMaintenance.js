import { getAddress, isHexString } from 'ethers'
import api from './api.js'

export const maintenanceDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })
export const eventId = row => `intervention-${row.transactionHash}-${row.logIndex}`

export async function getGarageHistory(walletAddress, signal) {
  const address = getAddress(walletAddress)
  const { data } = await api.get('/maintenance', { params: { garageWallet: address }, signal })
  if (typeof data?.garageWallet !== 'string' || data.garageWallet.toLowerCase() !== address.toLowerCase() || !Array.isArray(data.records)) {
    throw new Error('L’API n’a pas renvoyé l’historique du portefeuille connecté.')
  }
  const records = data.records.map(row => {
    if (typeof row?.garageWallet !== 'string' || row.garageWallet.toLowerCase() !== address.toLowerCase()) {
      throw new Error('Le portefeuille indiqué dans l’historique ne correspond pas à votre garage.')
    }
    if (!isHexString(row.vehicleId, 32) || !isHexString(row.transactionHash, 32) ||
        !Number.isSafeInteger(row.logIndex) || !Number.isInteger(row.maintenanceType) ||
        !Number.isSafeInteger(row.blockTimestamp) || !Number.isFinite(new Date(row.blockTimestamp * 1000).getTime()) ||
        !(/^\d+$/.test(row.mileage) && (typeof row.mileage === 'string' || Number.isSafeInteger(row.mileage)))) {
      throw new Error('Une intervention renvoyée par l’API est illisible.')
    }
    return { ...row, vehicleId: row.vehicleId.toLowerCase(), mileage: BigInt(row.mileage) }
  })
  // L’API fournit l’ordre d’indexation pour départager deux événements de même date et de même index.
  return records.reverse().sort((a, b) => b.blockTimestamp - a.blockTimestamp || b.logIndex - a.logIndex)
}
