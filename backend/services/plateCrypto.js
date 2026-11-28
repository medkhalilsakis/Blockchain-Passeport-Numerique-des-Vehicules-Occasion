import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { AbiCoder, hexlify, keccak256 } from 'ethers';
import { HttpError } from '../middleware/errorHandler.js';

function key(variable) {
  const value = process.env[variable];
  if (!/^[a-fA-F0-9]{64}$/.test(value ?? '')) throw new HttpError(503, 'Configuration cryptographique des matricules indisponible.');
  return Buffer.from(value, 'hex');
}

export const generatePlateSalt = () => hexlify(randomBytes(32));
export const plateCommitment = (plate, salt) => keccak256(AbiCoder.defaultAbiCoder().encode(['string', 'bytes32'], [plate, salt]));
export const lookupHash = plate => createHmac('sha256', key('PLATE_LOOKUP_SECRET')).update(plate, 'utf8').digest('hex');

export function encryptSalt(salt, binding) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key('PLATE_SALT_ENCRYPTION_KEY'), iv);
  cipher.setAAD(Buffer.from(binding));
  const encrypted = Buffer.concat([cipher.update(Buffer.from(salt.slice(2), 'hex')), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
}

export function decryptSalt(envelope, binding) {
  const encryptionKey = key('PLATE_SALT_ENCRYPTION_KEY');
  try {
    const bytes = Buffer.from(envelope, 'base64');
    if (bytes.length !== 60) throw new Error();
    const cipher = createDecipheriv('aes-256-gcm', encryptionKey, bytes.subarray(0, 12));
    cipher.setAuthTag(bytes.subarray(12, 28));
    cipher.setAAD(Buffer.from(binding));
    return hexlify(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]));
  } catch {
    throw new HttpError(409, 'Intégrité de l’association de matricule non vérifiée.');
  }
}
