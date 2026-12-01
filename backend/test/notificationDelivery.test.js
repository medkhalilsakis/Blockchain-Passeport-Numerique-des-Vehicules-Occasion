import test from 'node:test';
import assert from 'node:assert/strict';
import { id } from 'ethers';
import request from 'supertest';
import { startPlateNetwork } from '../test-support/plateNetwork.js';
import { reviewMailbox } from '../test-support/reviewMail.js';

test('aucune invitation SMTP et notification finale sans lien de validation', async (t) => {
  const { app, admin, registry, db, garage, owner } = await startPlateNetwork(t);
  const mail = await reviewMailbox(t);
  const { syncFinalizedEvents } = await import('../services/blockchainListener.js');
  const { deliverNotifications } = await import('../services/notificationService.js');
  const api = request(app);
  const contact = { wallet:owner.address,name:'Titulaire de test',email:'owner@example.invalid',verified:true };
  async function login(signer) {
    const challenge = await api.post('/api/v1/auth/nonce').send({ address: signer.address }).expect(200);
    const session = await api.post('/api/v1/auth/verify')
      .send({ address: signer.address, signature: await signer.signMessage(challenge.body.message) }).expect(200);
    return 'Bearer ' + session.body.token;
  }
  const auth = await login(admin);
  const reserved = (await api.post('/api/v1/admin/vehicles/reservations').set('Authorization',auth)
    .send({registrationNumber:'230TUN2384',brand:'Renault',model:'Clio',year:2021,owner:contact}).expect(201)).body;
  const vehicle = reserved.vehicleId;
  const receipt = await (await registry.registerVehicle(vehicle,reserved.plateCommitment,owner.address)).wait();
  const passport = (await api.post('/api/v1/vehicles/reservations/'+reserved.reservationId+'/confirm').set('Authorization',auth)
    .send({transactionHash:receipt.hash}).expect(200)).body;
  await (await registry.authorizeGarage(garage.address)).wait();
  await syncFinalizedEvents();
  await deliverNotifications();
  assert.equal(mail.messages.length, 0);
  assert.equal(db.prepare('SELECT COUNT(*) FROM OWNER_NOTIFICATIONS').pluck().get(), 0);
  await (await registry.connect(garage).submitMaintenance(vehicle, 12500, 1, id('facture'))).wait();
  await syncFinalizedEvents();
  const notice = db.prepare('SELECT * FROM OWNER_NOTIFICATIONS').get();
  assert.equal(notice.record_index, 0);
  assert.equal(notice.token_hash, null);
  assert.equal(db.prepare("SELECT COUNT(*) FROM NOTIFICATION_DELIVERIES WHERE channel='review'").pluck().get(), 0);
  // Une ancienne livraison en file d’attente ne doit pas émettre de lien.
  db.prepare("INSERT INTO NOTIFICATION_DELIVERIES(notification_id,channel,delivery_status) VALUES(?,'review','pending')")
    .run(notice.notification_id);
  await deliverNotifications();
  assert.equal(mail.messages.length, 0);
  await api.put('/api/v1/admin/vehicles/'+passport.public_id+'/owner-contact').set('Authorization',auth)
    .send({...contact,email:'titulaire@example.invalid'}).expect(204);
  const ownerAuth = await login(owner);
  const URL = '/api/v1/owner/requests/' + notice.id;
  const data = (await api.post(URL + '/typed-data').set('Authorization', ownerAuth).send({ decision: 1 }).expect(200)).body;
  const result = await api.post(URL + '/submit').set('Authorization', ownerAuth)
    .send({ signature: await owner.signTypedData(data.domain, data.types, data.value) }).expect(200);
  assert.equal(result.body.status,'confirmed');
  await syncFinalizedEvents();
  await deliverNotifications();
  await deliverNotifications();
  assert.equal(db.prepare("SELECT delivery_status FROM NOTIFICATION_DELIVERIES WHERE channel='result'").pluck().get(),'sent');
  assert.equal(mail.messages.length, 1);
  assert.match(mail.messages[0], /titulaire@example.invalid/);
  assert.doesNotMatch(mail.messages[0], /\/owner\//);
});
