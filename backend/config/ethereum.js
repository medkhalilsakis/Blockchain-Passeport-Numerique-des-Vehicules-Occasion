import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });

export const chainId = 31337;
export const rpcUrl = process.env.RPC_URL ?? 'http://127.0.0.1:8545';
export const registryAddress = process.env.CONTRACT_ADDRESS ?? process.env.VEHICLE_REGISTRY_ADDRESS;
