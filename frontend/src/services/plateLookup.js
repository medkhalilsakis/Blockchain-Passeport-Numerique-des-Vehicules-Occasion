import api from './api.js'
import { normalizeRegistrationNumber } from '../../../shared/registrationNumber.mjs'

export async function lookupPlate(value, signal) {
  const registrationNumber = normalizeRegistrationNumber(value)
  const { data } = await api.get('/vehicles/lookup', { params: { registrationNumber }, signal })
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(data?.public_id) || data.status !== 'confirmed') {
    throw new Error('La réponse de vérification du passeport est invalide.')
  }
  return data
}
