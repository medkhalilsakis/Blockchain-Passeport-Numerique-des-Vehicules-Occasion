import { z } from 'zod';
import { archiveGarage, createGarage, listGarages, syncGarageStatus } from '../services/garageService.js';
import { hash, label, walletAddress } from '../utils/validation.js';

const registration = z.strictObject({ walletAddress, name: label, street:z.string().trim().max(200).optional(), city:z.string().trim().max(120).optional(), businessPhone:z.string().trim().max(40).optional(), notes:z.string().trim().max(1000).optional(), transactionHash: hash });
const statusUpdate = z.strictObject({ transactionHash: hash });
const garageParams = z.object({ walletAddress });

export async function registerGarage(req, res) {
  res.status(201).json(await createGarage(registration.parse(req.body)));
}

export async function showGarages(_req, res) {
  res.json((await listGarages()).map(({ walletAddress, name, status, city, createdAt }) =>
    ({ walletAddress, name, status, city, createdAt })));
}

export async function showAdminGarages(_req, res) {
  res.set('Cache-Control','private, no-store').json(await listGarages());
}

export async function updateGarageStatus(req, res) {
  const { walletAddress } = garageParams.parse(req.params);
  const { transactionHash } = statusUpdate.parse(req.body);
  res.json(await syncGarageStatus(walletAddress, transactionHash));
}

export async function removeGarage(req, res) {
  const { walletAddress } = garageParams.parse(req.params);
  const { transactionHash } = statusUpdate.partial().parse(req.body ?? {});
  await archiveGarage(walletAddress, transactionHash);
  res.status(204).end();
}
