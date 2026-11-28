import { getAddress, isAddress, ZeroAddress, ZeroHash } from 'ethers';
import { z } from 'zod';

export const hash = z.string().regex(/^0x[0-9a-fA-F]{64}$/).transform(value => value.toLowerCase());
export const vehicleId = hash.refine(value => value !== ZeroHash, 'Identifiant de véhicule nul.');
export const walletAddress = z.string().refine(isAddress, 'Adresse Ethereum invalide.')
  .transform(getAddress).refine(value => value !== ZeroAddress, 'Adresse Ethereum nulle.');
export const label = z.string().trim().min(1).max(160);

const vin = /\b(?=[A-HJ-NPR-Z\d]{0,16}\d)[A-HJ-NPR-Z\d]{17}\b/i;
const publicLabel = label.refine(value => !vin.test(value), 'Retirez le numéro VIN.');
export const vehicleMetadata = z.strictObject({
  brand: publicLabel,
  model: publicLabel,
  year: z.int().min(1886).refine(value => value <= new Date().getUTCFullYear() + 1, 'Année trop élevée.'),
});
export const vehicleNotes = z.string().trim().max(1000).refine(value => !vin.test(value), 'Retirez le numéro VIN.').nullish();
