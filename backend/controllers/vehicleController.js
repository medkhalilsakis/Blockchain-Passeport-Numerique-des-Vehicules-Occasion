import { confirmReservation, lookupVehicle, publicVehicle, reserveVehicle } from '../services/vehicleReservation.js';
import { z } from 'zod';
import { createVehicle, getGarageMaintenance, getVehicle, getMaintenance } from '../services/vehicleService.js';
import { HttpError } from '../middleware/errorHandler.js';
import { hash, label, vehicleId, walletAddress } from '../utils/validation.js';

const vin = /\b(?=[A-HJ-NPR-Z\d]{0,16}\d)[A-HJ-NPR-Z\d]{17}\b/i;
const publicLabel = label.refine(value => !vin.test(value), 'Retirez le numéro VIN.');
const registration = z.strictObject({
  vehicleId, brand: publicLabel, model: publicLabel,
  year: z.int().min(1886).refine(value => value <= new Date().getUTCFullYear() + 1, 'Année trop élevée.'),
  transactionHash: hash,
  additionalInfo: z.string().trim().max(1000).refine(value => !vin.test(value), 'Retirez le numéro VIN.').nullish(),
});
const vehicleParams = z.object({ vehicleId });
const garageQuery = z.object({ garageWallet: walletAddress });

export async function registerVehicle(req, res) {
  const input = registration.parse(req.body);
  res.status(201).json(await createVehicle(input, req.user.address));
}

export function showVehicle(req, res) {
  const { vehicleId } = vehicleParams.parse(req.params);
  res.json(getVehicle(vehicleId));
}

export async function showMaintenance(req, res) {
  const { vehicleId } = vehicleParams.parse(req.params);
  res.vary('Authorization').set('Cache-Control', 'private, no-store');
  res.json(await getMaintenance(vehicleId, req.user?.walletAddress));
}

export function showGarageMaintenance(req, res) {
  const { garageWallet } = garageQuery.parse(req.query);
  const address = req.user.walletAddress;
  if (garageWallet !== address) throw new HttpError(403, 'Accès réservé aux interventions de votre garage.');
  res.set('Cache-Control', 'no-store').json(getGarageMaintenance(address));
}

export function reserve(req, res) {
  const input = registration.omit({ vehicleId: true, transactionHash: true })
    .extend({ registrationNumber: z.string().max(64) }).parse(req.body);
  const key = z.uuid().optional().parse(req.get('Idempotency-Key'));
  res.status(201).set('Cache-Control', 'no-store').json(reserveVehicle(input, key));
}

export async function confirm(req, res) {
  const id = z.uuid().parse(req.params.reservationId);
  const { transactionHash } = z.strictObject({ transactionHash: hash }).parse(req.body);
  res.set('Cache-Control', 'no-store').json(await confirmReservation(id, transactionHash, req.user.address));
}

export async function lookup(req, res) {
  const { registrationNumber } = z.strictObject({ registrationNumber: z.string().max(64) }).parse(req.query);
  res.json(await lookupVehicle(registrationNumber));
}

export async function publicPassport(req, res) {
  res.set('Cache-Control', 'no-store').json(await publicVehicle(z.uuid().parse(req.params.publicId)));
}
