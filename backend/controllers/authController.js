import { issueNonce, verifyWallet, walletProfile } from '../services/authService.js';

export function requestNonce(req, res) {
  const challenge = issueNonce(req.body?.address);
  console.info('[auth/nonce]', { address: challenge.address });
  res.set('Cache-Control', 'no-store').json(challenge);
}

export async function verifySignature(req, res) {
  const session = await verifyWallet(req.body?.address, req.body?.signature);
  res.set('Cache-Control', 'no-store').json(session);
}

export async function currentUser(req, res) {
  res.set('Cache-Control', 'no-store').json(await walletProfile(req.user.walletAddress));
}
