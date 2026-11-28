import { z } from 'zod';
import { createGarage, listGarages, syncGarageStatus } from '../services/garageService.js';
import { hash, label, walletAddress } from '../utils/validation.js';

const registration = z.strictObject({ walletAddress, name: label, transactionHash: hash });
const statusUpdate = z.strictObject({ transactionHash: hash });
const garageParams = z.object({ walletAddress });

export async function registerGarage(req, res) {
  res.status(201).json(await createGarage(registration.parse(req.body)));
}

export function showGarages(_req, res) {
  res.json(listGarages());
}

export async function updateGarageStatus(req, res) {
  const { walletAddress } = garageParams.parse(req.params);
  const { transactionHash } = statusUpdate.parse(req.body);
  res.json(await syncGarageStatus(walletAddress, transactionHash));
}
