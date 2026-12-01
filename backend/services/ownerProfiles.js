import { HttpError } from '../middleware/errorHandler.js';

export function findOwnerProfile(db, address) {
  return db.prepare('SELECT first_name AS firstName, last_name AS lastName FROM OWNER_PROFILES WHERE wallet_address=?').get(address);
}

export function storeOwnerProfile(db, { address, firstName, lastName }) {
  db.prepare('INSERT INTO OWNER_PROFILES(wallet_address,first_name,last_name) VALUES(?,?,?) ON CONFLICT(wallet_address) DO NOTHING')
    .run(address, firstName, lastName);
  const stored = findOwnerProfile(db, address);
  if (stored.firstName !== firstName || stored.lastName !== lastName) {
    throw new HttpError(409, 'Cette adresse possède déjà une fiche différente. Vérifiez à nouveau le portefeuille.');
  }
}
