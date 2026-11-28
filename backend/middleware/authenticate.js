import { getAddress, isAddress } from 'ethers';
import jwt from 'jsonwebtoken';
import { appOrigin, jwtSecret } from '../config/env.js';
import { getGarageSnapshot, getRegistryAdmin } from '../services/registryService.js';
import { HttpError } from './errorHandler.js';

export function authenticate(req, res, next) {
  const token = /^Bearer +([^\s]+)$/i.exec(req.get('Authorization') ?? '')?.[1];
  try {
    const claims = jwt.verify(token, jwtSecret, { algorithms: ['HS256'], issuer: appOrigin });
    if (!Number.isSafeInteger(claims.exp) || !isAddress(claims.sub)) {
      throw new jwt.JsonWebTokenError('Claims JWT invalides.');
    }
    const walletAddress = getAddress(claims.sub);
    req.user = { address: walletAddress, walletAddress };
  } catch (error) {
    if (!(error instanceof jwt.JsonWebTokenError)) throw error;
    res.set('WWW-Authenticate', 'Bearer');
    throw new HttpError(401, 'Jeton Bearer absent, invalide ou expiré.');
  }
  next();
}

export async function requireAdmin(req, _res, next) {
  const admin = await getRegistryAdmin();
  if (admin !== req.user.address) throw new HttpError(403, 'Accès réservé à l’administrateur du registre.');
  next();
}

export async function requireGarage(req, _res, next) {
  const { status } = await getGarageSnapshot(req.user.address);
  if (status !== 'authorized') throw new HttpError(403, 'Un garage agréé par le registre est requis.');
  next();
}
