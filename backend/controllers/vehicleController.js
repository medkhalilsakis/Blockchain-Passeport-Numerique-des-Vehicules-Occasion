import { z } from 'zod';
import { createVehicle, getVehicle, getMaintenance } from '../services/vehicleService.js';
import { hash, label, vehicleId } from '../utils/validation.js';

const registration = z.strictObject({
  vehicleId, brand: label, model: label,
  year: z.int().min(1886).refine(value => value <= new Date().getUTCFullYear() + 1, 'Année trop élevée.'),
  transactionHash: hash,
});
const vehicleParams = z.object({ vehicleId });

export async function registerVehicle(req, res) {
  const input = registration.parse(req.body);
  res.status(201).json(await createVehicle(input, req.user.address));
}

export function showVehicle(req, res) {
  const { vehicleId } = vehicleParams.parse(req.params);
  res.json(getVehicle(vehicleId));
}

export function showMaintenance(req, res) {
  const { vehicleId } = vehicleParams.parse(req.params);
  res.json(getMaintenance(vehicleId));
}
