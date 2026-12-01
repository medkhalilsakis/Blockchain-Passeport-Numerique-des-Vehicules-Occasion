import { statuses } from '../utils/maintenanceStatus.js'
import { isHexString } from 'ethers'
import api from './api.js'

export async function getPassportExtras(resource, vehicleId, signal) {
  try {
    const { data } = await api.get('/' + resource + '/' + vehicleId, { signal })
    if (data?.vehicleId?.toLowerCase() !== vehicleId) throw new Error()
    if (resource === 'maintenance' && !Array.isArray(data.records)) throw new Error()
    if (resource === 'vehicles' && (typeof data.brand !== 'string' || typeof data.model !== 'string' ||
        (data.year != null && !Number.isInteger(data.year)))) throw new Error()
    return { data }
  } catch (error) {
    return { missing: error.response?.status === 404, unavailable: error.response?.status !== 404 }
  }
}

function recordKey(garage, hash, mileage, timestamp, type) {
  return [garage?.toLowerCase(), hash?.toLowerCase(), mileage, timestamp, type].join('|')
}

function chainRecordKey(record) {
  return recordKey(record.garage, record.detailsHash, record.mileage, record.timestamp, record.maintenanceType)
}

export function passportTimeline(records, events, indexedRows) {
  const indexed = new Map()
  for (const row of indexedRows) {
    if (!isHexString(row?.detailsHash, 32) || !isHexString(row.garageWallet, 20) || !isHexString(row.transactionHash, 32)) continue
    const key = recordKey(row.garageWallet, row.detailsHash, row.mileage, row.blockTimestamp, row.maintenanceType)
    if (!indexed.has(key)) indexed.set(key, [])
    indexed.get(key).push(row)
  }
  const matches = new Map()
  for (const record of records) {
    const key = chainRecordKey(record)
    if (!matches.has(key)) matches.set(key, { count: 0, logs: [], next: 0 })
    matches.get(key).count++
  }
  for (const event of events) {
    if (!['MaintenanceAdded','MaintenanceSubmitted'].includes(event.name)) continue
    matches.get(chainRecordKey(event.args))?.logs.push(event)
  }
  // Des interventions identiques sont départagées par l’ordre du contrat et du journal.
  // Un journal incomplet ne permet pas d’attribuer un hash à un doublon ambigu.
  return records.map((record, index) => {
    const key = chainRecordKey(record)
    const match = matches.get(key)
    const log = match.logs.length === match.count ? match.logs[match.next++] : null
    const candidates = indexed.get(key) ?? []
    const extra = log ? candidates.find(row => row.transactionHash?.toLowerCase() === log.hash && row.logIndex === log.index)
      : candidates.length === 1 ? candidates[0] : null
    const decisionEvent = events.find(e => e.name === ['','MaintenanceApproved','MaintenanceRejected','MaintenanceExpired'][Number(record.status)]
      && e.args.recordIndex === BigInt(index) && e.args.timestamp === record.decisionTimestamp
      && (e.args.owner ?? e.args.caller) === record.decisionBy)
    return { index, decisionTransaction:decisionEvent?.hash, garageName:extra?.garageName, status: statuses[Number(record.status ?? 4)], decisionBy:record.decisionBy, decisionTimestamp:record.decisionTimestamp, reasonHash:record.decisionReasonHash, mileage: record.mileage, timestamp: record.timestamp, garage: record.garage,
      type: Number(record.maintenanceType), hash: record.detailsHash, transaction: log?.hash,
      description: typeof extra?.description === 'string' ? extra.description.trim() : '',
      documentId: /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(extra?.documentId) ? extra.documentId : null }
  })
}
