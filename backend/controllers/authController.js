import { issueNonce, verifyWallet } from '../services/authService.js';

export function requestNonce(req, res) {
  const challenge = issueNonce(req.body?.address);
  res.set('Cache-Control', 'no-store').json(challenge);
}

export function verifySignature(req, res) {
  const session = verifyWallet(req.body?.address, req.body?.signature);
  res.set('Cache-Control', 'no-store').json(session);
}
