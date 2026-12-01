import { randomBytes } from 'node:crypto';
import { getAddress, isAddress, verifyMessage } from 'ethers';
import { getWalletPermissions } from './contractService.js';
import jwt from 'jsonwebtoken';
import { appOrigin, chainId, jwtSecret } from '../config/env.js';
import { getDatabase } from '../database/connection.js';
import { HttpError } from '../middleware/errorHandler.js';
import { canAccessOwner } from './ownerDashboard.js';

const nonceLifetime = 5 * 60;
const tokenLifetime = 15 * 60;
const inactiveNonce = 'Nonce absent, expiré ou déjà utilisé. Demandez un nouveau nonce.';

function normalizeAddress(address) {
  if (!isAddress(address)) throw new HttpError(400, 'Adresse Ethereum invalide.');
  return getAddress(address);
}

function signingMessage(address, nonce, expiresAt) {
  return [
    `${appOrigin} wants you to sign in with your Ethereum account:`,
    address,
    '',
    'Sign in to AutoTrust.',
    '',
    `URI: ${appOrigin}`,
    'Version: 1',
    `Chain ID: ${chainId}`,
    `Nonce: ${nonce}`,
    `Issued At: ${new Date((expiresAt - nonceLifetime) * 1000).toISOString()}`,
    `Expiration Time: ${new Date(expiresAt * 1000).toISOString()}`,
  ].join('\n');
}

export function issueNonce(inputAddress) {
  const address = normalizeAddress(inputAddress);
  const nonce = randomBytes(32).toString('hex');
  const expiresAt = Math.floor(Date.now() / 1000) + nonceLifetime;
  getDatabase().prepare(`
    INSERT INTO WALLET_NONCES (wallet_address, nonce, expires_at) VALUES (?, ?, ?)
    ON CONFLICT(wallet_address) DO UPDATE SET nonce = excluded.nonce, expires_at = excluded.expires_at
  `).run(address, nonce, expiresAt);

  return { address, nonce, chainId, expiresAt, message: signingMessage(address, nonce, expiresAt) };
}

export async function walletProfile(address) {
  const [permissions, owner] = await Promise.all([getWalletPermissions(address), canAccessOwner(address)]);
  const roles = address === permissions.admin ? ['ADMIN'] : permissions.authorizedGarage ? ['GARAGE'] : [];
  if (owner) roles.push('OWNER');
  if (!roles.length) throw new HttpError(403, 'Ce portefeuille n’est associé à aucun espace AutoTrust.');
  return { address, role: roles[0], chainId, roles };
}

export async function verifyWallet(inputAddress, signature) {
  const address = normalizeAddress(inputAddress);
  if (typeof signature !== 'string' || !signature) {
    throw new HttpError(400, 'La signature Ethereum est requise.');
  }

  const db = getDatabase();
  const challenge = db.prepare(`
    SELECT nonce, expires_at FROM WALLET_NONCES
    WHERE wallet_address = ? AND expires_at > unixepoch()
  `).get(address);
  if (!challenge) throw new HttpError(401, inactiveNonce);

  const message = signingMessage(address, challenge.nonce, challenge.expires_at);
  let signer;
  try {
    signer = verifyMessage(message, signature);
  } catch {
    throw new HttpError(401, 'Signature Ethereum invalide.');
  }
  if (signer !== address) throw new HttpError(401, 'La signature ne correspond pas au portefeuille.');

  await walletProfile(address);
  const token = jwt.sign({}, jwtSecret, {
    algorithm: 'HS256', issuer: appOrigin, subject: address, expiresIn: tokenLifetime,
  });
  const consumed = db.prepare(`
    DELETE FROM WALLET_NONCES WHERE wallet_address = ? AND nonce = ? AND expires_at > unixepoch()
  `).run(address, challenge.nonce);
  if (consumed.changes !== 1) throw new HttpError(401, inactiveNonce);

  return { token, tokenType: 'Bearer', expiresIn: tokenLifetime };
}
