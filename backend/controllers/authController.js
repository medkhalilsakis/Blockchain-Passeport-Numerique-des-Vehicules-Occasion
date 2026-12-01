import { getDatabase } from '../database/connection.js';
import { findOwnerProfile } from '../services/ownerProfiles.js';
import { chainId } from '../config/ethereum.js';
import { issueNonce, verifyWallet } from '../services/authService.js';
import { getWalletPermissions } from '../services/contractService.js';

export function requestNonce(req, res) {
  const challenge = issueNonce(req.body?.address);
  console.info('[auth/nonce]', { address: challenge.address });
  res.set('Cache-Control', 'no-store').json(challenge);
}

export function verifySignature(req, res) {
  const session = verifyWallet(req.body?.address, req.body?.signature);
  res.set('Cache-Control', 'no-store').json(session);
}

export async function currentUser(req, res) {
  const address = req.user.walletAddress;
  const { admin, authorizedGarage, ownsVehicle, contractAddress, block } = await getWalletPermissions(address);
  const role = address.toLowerCase() === admin.toLowerCase() ? 'ADMIN' : authorizedGarage ? 'GARAGE' : ownsVehicle ? 'OWNER' : 'USER';
  console.info('[auth/me]', { address, admin, authorizedGarage, role, chainId, contractAddress, block });
  const ownerProfile = ownsVehicle ? findOwnerProfile(getDatabase(), address) ?? null : null;
  res.set('Cache-Control', 'private, no-store').json({ address, role, ownsVehicle, authorizedGarage, chainId, ownerProfile });
}
