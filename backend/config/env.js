export { chainId, registryAddress, rpcUrl } from './ethereum.js';

const rawPort = process.env.PORT ?? '4000';
export const port = Number(rawPort);

if (!/^\d+$/.test(rawPort) || port > 65535) {
  throw new Error('PORT doit être un entier compris entre 0 et 65535.');
}

export const appOrigin = new URL(process.env.FRONTEND_BASE_URL || 'http://localhost:5173').origin;
export const jwtSecret = process.env.JWT_SECRET;

if (!jwtSecret?.trim() || Buffer.byteLength(jwtSecret, 'utf8') < 32) {
  throw new Error('JWT_SECRET doit contenir au moins 32 octets.');
}
