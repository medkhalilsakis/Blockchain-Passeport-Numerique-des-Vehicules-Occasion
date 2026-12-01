import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

if (!process.env.INSTANCE_ID) dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });

export const chainId = Number(process.env.CHAIN_ID || 31337);
if (!Number.isSafeInteger(chainId) || chainId < 1) throw new Error('CHAIN_ID invalide.');
export const rpcUrl = process.env.RPC_URL ?? 'http://127.0.0.1:8545';
export const registryAddress = process.env.CONTRACT_ADDRESS ?? process.env.VEHICLE_REGISTRY_ADDRESS;
