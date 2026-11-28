import { getAddress, isAddress, ZeroAddress, ZeroHash } from 'ethers';
import { z } from 'zod';

export const hash = z.string().regex(/^0x[0-9a-fA-F]{64}$/).transform(value => value.toLowerCase());
export const vehicleId = hash.refine(value => value !== ZeroHash, 'Identifiant de véhicule nul.');
export const walletAddress = z.string().refine(isAddress, 'Adresse Ethereum invalide.')
  .transform(getAddress).refine(value => value !== ZeroAddress, 'Adresse Ethereum nulle.');
export const label = z.string().trim().min(1).max(160);
