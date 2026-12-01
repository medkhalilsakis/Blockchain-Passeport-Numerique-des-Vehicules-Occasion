import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { walletAddress } from '../utils/validation.js';
import { HttpError } from '../middleware/errorHandler.js';

const details = z.strictObject({
  name: z.string().trim().min(1).max(160),
  email: z.string().trim().pipe(z.union([z.email().max(254), z.literal('')])).optional(),
  phone: z.string().trim().regex(/^(?:\+?[0-9][0-9 ()-]{5,30}[0-9])?$/).optional(),
  street: z.string().trim().max(240).optional(),
  city: z.string().trim().max(100).optional(),
  postalCode: z.string().trim().max(20).optional(),
});
const hasContact = owner => Boolean(owner.email || owner.phone);
const contactRequired = { path: ['email'], message: 'Email ou téléphone requis' };
const ownerReference = z.strictObject({ wallet: walletAddress, verified: z.literal(true) });
export const ownerIdentity = details.extend(ownerReference.shape).refine(hasContact, contactRequired);
export const registrationOwner = z.union([ownerReference, ownerIdentity]);
export const ownerProfile = details.extend({
  street: details.shape.street.default(''),
  city: details.shape.city.default(''),
  postalCode: details.shape.postalCode.default(''),
}).refine(hasContact, contactRequired);

function key() {
  const root = process.env.PLATE_SALT_ENCRYPTION_KEY;
  if (!/^[0-9a-f]{64}$/i.test(root ?? '')) throw new HttpError(503, 'Clé de chiffrement privée indisponible.');
  return hkdfSync('sha256', Buffer.from(root, 'hex'), Buffer.alloc(0), 'AutoTrust/owner-contact/v1', 32);
}
export function seal(text, binding) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from(binding));
  const bytes = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString('base64');
}
export function unseal(envelope, binding) {
  if (!envelope) return null;
  const bytes = Buffer.from(envelope, 'base64');
  const cipher = createDecipheriv('aes-256-gcm', key(), bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(binding));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8');
}
export function findOwnerProfile(db, wallet) {
  const row = db.prepare(`SELECT wallet_address,full_name,email_encrypted,phone_encrypted,postal_address_encrypted
    FROM OWNERS WHERE wallet_address=?`).get(wallet);
  if (!row) return null;
  const address = row.wallet_address;
  const postal = JSON.parse(unseal(row.postal_address_encrypted, address + ':postal') ?? '{}');
  return {
    wallet: address,
    name: row.full_name,
    email: unseal(row.email_encrypted, address + ':email') ?? '',
    phone: unseal(row.phone_encrypted, address + ':phone') ?? '',
    street: postal.street ?? '',
    city: postal.city ?? '',
    postalCode: postal.postalCode ?? '',
  };
}

export function saveOwner(db, owner) {
  const email = seal(owner.email || '', owner.wallet + ':email');
  const phone = owner.phone ? seal(owner.phone, owner.wallet + ':phone') : null;
  const { street, city, postalCode } = owner;
  const postal = [street, city, postalCode].some(value => value !== undefined)
    ? seal(JSON.stringify({ street, city, postalCode }), owner.wallet + ':postal')
    : null;
  db.prepare(
    `INSERT INTO OWNERS(wallet_address,full_name,email_encrypted,phone_encrypted,postal_address_encrypted,verification_status)
    VALUES(?,?,?,?,?,'verified') ON CONFLICT(wallet_address) DO UPDATE SET full_name=excluded.full_name,
    email_encrypted=excluded.email_encrypted,phone_encrypted=excluded.phone_encrypted,
    postal_address_encrypted=COALESCE(excluded.postal_address_encrypted,OWNERS.postal_address_encrypted)`,
  ).run(owner.wallet, owner.name, email, phone, postal);
  db.prepare('UPDATE OWNER_CONTACTS SET encrypted_email=?,encrypted_phone=? WHERE owner_wallet=?')
    .run(email, phone, owner.wallet);
}

export function ensureOwner(db, owner) {
  if (db.prepare('SELECT 1 FROM OWNERS WHERE wallet_address=?').get(owner.wallet)) return;
  if (!owner.name) throw new HttpError(409, 'Renseignez les coordonnées de ce nouveau propriétaire.');
  saveOwner(db, owner);
}

export function saveVehicleContact(db, vehicleId, wallet) {
  db.prepare(
    `INSERT INTO OWNER_CONTACTS SELECT ?,wallet_address,email_encrypted,phone_encrypted,verification_status
    FROM OWNERS WHERE wallet_address=? ON CONFLICT(vehicle_id,owner_wallet) DO UPDATE SET encrypted_email=excluded.encrypted_email,
    encrypted_phone=excluded.encrypted_phone,verification_status=excluded.verification_status`,
  ).run(vehicleId, wallet);
}
