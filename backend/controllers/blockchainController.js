import { getAddress, isAddress } from 'ethers';
import { chainId, registryAddress } from '../config/env.js';
import { HttpError } from '../middleware/errorHandler.js';
import { checkConnection } from '../services/contractService.js';

export async function getBlockchainStatus(_req, res) {
  res.set('Cache-Control', 'no-store');
  try {
    const connection = await checkConnection();
    return res.json({ connected: true, ...connection });
  } catch (error) {
    return res.status(error instanceof HttpError && error.status === 504 ? 504 : 503).json({
      connected: false,
      contractAddress: isAddress(registryAddress) ? getAddress(registryAddress) : null,
      chainId: null,
      expectedChainId: chainId,
      error: error instanceof HttpError ? error.message : 'Vérification de la connexion Ethereum impossible.',
    });
  }
}
