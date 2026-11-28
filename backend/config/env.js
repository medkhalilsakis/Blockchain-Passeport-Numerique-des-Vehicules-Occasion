import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const envPath = fileURLToPath(new URL('../.env', import.meta.url));
dotenv.config({ path: envPath, quiet: true });

const rawPort = process.env.PORT ?? '4000';
export const port = Number(rawPort);

if (!/^\d+$/.test(rawPort) || port > 65535) {
  throw new Error('PORT doit être un entier compris entre 0 et 65535.');
}

export const appOrigin = 'http://localhost:5173';
export const chainId = 31337;
export const rpcUrl = process.env.RPC_URL ?? 'http://127.0.0.1:8545';
export const registryAddress = process.env.VEHICLE_REGISTRY_ADDRESS ?? '0x5FbDB2315678afecb367f032d93F642f64180aa3';
export const jwtSecret = process.env.JWT_SECRET;

if (!jwtSecret?.trim() || Buffer.byteLength(jwtSecret, 'utf8') < 32) {
  throw new Error('JWT_SECRET doit contenir au moins 32 octets.');
}
