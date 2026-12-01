import { randomUUID } from 'node:crypto';
import nodemailer from 'nodemailer';
import { getDatabase } from '../database/connection.js';
import { registryAddress } from '../config/ethereum.js';
import { unseal } from './ownerIdentity.js';
import { getTransactionEvents } from './contractService.js';

const titles = {
  OwnershipProposed: 'Véhicule à rattacher',
  MaintenanceSubmitted: 'Intervention à examiner',
  MaintenanceApproved: 'Intervention approuvée',
  MaintenanceRejected: 'Intervention contestée',
  MaintenanceExpired: 'Délai de décision expiré',
};
export function notifyOwner(db, event, wallet, recordId) {
  const { name, args, transactionHash, logIndex } = event;
  const row = db
    .prepare(
      `INSERT INTO NOTIFICATIONS(registry,recipient_wallet,vehicle_id,maintenance_id,
    notification_type,title,message,tx,log_index,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT DO NOTHING RETURNING id`,
    )
    .get(
      registryAddress,
      wallet,
      args.vehicleId,
      recordId,
      name,
      titles[name],
      'Une opération a été enregistrée dans le registre AutoTrust.',
      transactionHash,
      logIndex,
      Number(args.timestamp),
    );
  if (!row) return;
  if (!['MaintenanceSubmitted','OwnershipProposed'].includes(name)) {
    db.prepare("INSERT INTO NOTIFICATION_DELIVERIES(notification_id,channel,delivery_status) VALUES(?,'result','pending')").run(row.id);
    return;
  }
  db.prepare(
    `INSERT INTO OWNER_NOTIFICATIONS(id,notification_id,vehicle_id,record_index,registry,owner_wallet,submission_hash,expires_at)
    VALUES(?,?,?,?,?,?,?,?)`,
  ).run(
    randomUUID(),
    row.id,
    args.vehicleId,
    name === 'OwnershipProposed' ? -1 : Number(args.recordIndex),
    registryAddress,
    wallet,
    transactionHash,
    Number(args.timestamp) + 7 * 86400,
  );
}

// A failed relay attempt is an application notification. Index -1 distinguishes it from a contract log.
export function queueRetry(db, requestId, hash) {
  const old = db
    .prepare(
      `SELECT n.*,parent.maintenance_id FROM OWNER_DECISIONS d JOIN OWNER_NOTIFICATIONS n ON n.id=d.notification_id
    JOIN NOTIFICATIONS parent ON parent.id=n.notification_id WHERE d.id=? AND (n.record_index=-1 OR n.expires_at>unixepoch())`,
    )
    .get(requestId);
  if (!old) return;
  const parent = db
    .prepare(
      `INSERT INTO NOTIFICATIONS(registry,recipient_wallet,vehicle_id,maintenance_id,notification_type,title,message,tx,log_index,created_at)
    VALUES(?,?,?,?,'RelayFailed','Nouvelle signature requise','La transaction précédente a échoué.',?,-1,unixepoch()) ON CONFLICT DO NOTHING RETURNING id`,
    )
    .get(old.registry, old.owner_wallet, old.vehicle_id, old.maintenance_id, hash);
  if (!parent) return;
  db.prepare(
    `INSERT INTO OWNER_NOTIFICATIONS(id,notification_id,vehicle_id,record_index,registry,owner_wallet,submission_hash,expires_at)
    VALUES(?,?,?,?,?,?,?,?)`,
  ).run(
    randomUUID(),
    parent.id,
    old.vehicle_id,
    old.record_index,
    old.registry,
    old.owner_wallet,
    old.submission_hash,
    old.expires_at,
  );
}

async function sendMessage(contact, subject, text) {
  const mail = unseal(contact.encrypted_email, contact.owner_wallet + ':email');
  const phone = unseal(contact.encrypted_phone, contact.owner_wallet + ':phone');
  if (mail && process.env.SMTP_URL && process.env.SMTP_FROM) {
    const transport = nodemailer.createTransport(process.env.SMTP_URL, {
      connectionTimeout: 10000,
      socketTimeout: 15000,
    });
    await transport.sendMail({
      from: process.env.SMTP_FROM,
      to: mail,
      subject: 'AutoTrust — ' + subject,
      text,
    });
  } else if (
    phone &&
    /^AC[0-9a-f]{32}$/i.test(process.env.TWILIO_ACCOUNT_SID ?? '') &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_FROM
  ) {
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const response = await fetch('https://api.twilio.com/2010-04-01/Accounts/' + sid + '/Messages.json', {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(sid + ':' + process.env.TWILIO_AUTH_TOKEN).toString('base64'),
      },
      body: new URLSearchParams({ To: phone, From: process.env.TWILIO_FROM, Body: text }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error('SMS refusé');
  } else throw new Error('Canal de livraison indisponible');
}

async function deliverResult(db) {
  const job = db.prepare(`UPDATE NOTIFICATION_DELIVERIES SET delivery_status='sending',attempt_count=attempt_count+1,next_attempt=unixepoch()+300
    WHERE id=(SELECT d.id FROM NOTIFICATION_DELIVERIES d JOIN NOTIFICATIONS n ON n.id=d.notification_id
      WHERE n.registry=? AND d.channel='result' AND n.notification_type IN ('MaintenanceApproved','MaintenanceRejected','MaintenanceExpired')
      AND d.delivery_status IN ('pending','retry','sending') AND d.next_attempt<=unixepoch()
      ORDER BY d.id LIMIT 1) RETURNING *`).get(registryAddress);
  if (!job) return;
  try {
    const row = db.prepare(`SELECT n.*,c.owner_wallet,c.encrypted_email,c.encrypted_phone FROM NOTIFICATIONS n JOIN OWNER_CONTACTS c
      ON c.vehicle_id=n.vehicle_id AND c.owner_wallet=n.recipient_wallet WHERE n.id=? AND c.verification_status='verified'`).get(job.notification_id);
    if (!row) throw new Error('Contact indisponible');
    const events = await getTransactionEvents(row.tx);
    if (!events.some(e => e.name===row.notification_type && e.args.vehicleId===row.vehicle_id)) throw new Error('Preuve indisponible');
    await sendMessage(row, row.title, row.title + '. Référence de la transaction Ethereum : ' + row.tx);
    db.prepare("UPDATE NOTIFICATION_DELIVERIES SET delivery_status='sent',sent_at=unixepoch() WHERE id=? AND attempt_count=?").run(job.id,job.attempt_count);
  } catch {
    db.prepare("UPDATE NOTIFICATION_DELIVERIES SET delivery_status='retry',next_attempt=unixepoch()+? WHERE id=? AND attempt_count=?")
      .run(Math.min(3600,30*2**job.attempt_count),job.id,job.attempt_count);
  }
}

export function deliverNotifications() {
  return deliverResult(getDatabase());
}
