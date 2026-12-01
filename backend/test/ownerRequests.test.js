import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { sha256 } from 'ethers';
import request from 'supertest';
import { startPlateNetwork } from '../test-support/plateNetwork.js';

test('connexion propriétaire, document privé, signature, reprise du relais et reçu canonique', async (t) => {
  const { app, registry, db, provider, admin, garage, owner, relayer } = await startPlateNetwork(t);
  const beforeRegistration = await provider.send('evm_snapshot', []);
  const api = request(app);
  const prefix = '/api/v1/owner';
  const { syncFinalizedEvents } = await import('../services/blockchainListener.js');
  async function login(signer, status) {
    const { body } = await api.post('/api/v1/auth/nonce').send({ address: signer.address }).expect(200);
    return (
      await api
        .post('/api/v1/auth/verify')
        .send({ address: signer.address, signature: await signer.signMessage(body.message) })
        .expect(status)
    ).body;
  }
  await login(owner, 403);
  const adminAuth = 'Bearer ' + (await login(admin, 200)).token;
  const contact = { name: 'Titulaire', wallet: owner.address, email: 'owner@example.invalid', verified: true };
  const { body: reserved } = await api.post('/api/v1/admin/vehicles/reservations').set('Authorization', adminAuth)
    .send({ registrationNumber: '230TUN2384', brand: 'Renault', model: 'Clio', year: 2021, owner: contact }).expect(201);
  const { vehicleId } = reserved;
  await login(owner, 403);
  const registration = await (await registry.registerVehicle(vehicleId, reserved.plateCommitment, owner.address)).wait();
  const { body: passport } = await api.post('/api/v1/vehicles/reservations/' + reserved.reservationId + '/confirm')
    .set('Authorization', adminAuth).send({ transactionHash: registration.hash }).expect(200);
  const ownerAuth = 'Bearer ' + (await login(owner, 200)).token;
  const profile = await api.get('/api/v1/auth/me').set('Authorization', ownerAuth).expect(200);
  assert.deepEqual(profile.body.roles, ['OWNER']);
  await api.get('/api/v1/admin/vehicles').set('Authorization', ownerAuth).expect(403);
  await api.get(prefix + '/dashboard').expect(401);
  const dashboard = () => api.get(prefix + '/dashboard').set('Authorization', ownerAuth).expect(200);
  const firstVehicle = async () => (await dashboard()).body.vehicles.find(vehicle => vehicle.publicId === passport.public_id);
  assert.equal((await firstVehicle()).active, true);
  assert.equal((await firstVehicle()).request, null);
  await api.get(prefix + '/profile').expect(401);
  const personalProfile = () => api.get(prefix + '/profile').set('Authorization', ownerAuth);
  assert.equal((await personalProfile().expect(200)).body.owner.email, contact.email);
  const ownerLookup = '/api/v1/admin/owners/' + owner.address.toLowerCase();
  await api.get(ownerLookup).set('Authorization', ownerAuth).expect(403);
  const registerSecond = ownerData => api.post('/api/v1/admin/vehicles/reservations').set('Authorization', adminAuth)
    .send({ registrationNumber: '205TUN8402', brand: 'Peugeot', model: '208', year: 2022, owner: ownerData, resumeMatching: true });
  const unknownWallet = '/api/v1/admin/owners/' + garage.address;
  assert.equal((await api.get(unknownWallet).set('Authorization', adminAuth).expect(200)).body.owner, null);
  await registerSecond({ wallet: garage.address, verified: true }).expect(409);
  assert.equal((await api.get(ownerLookup).set('Authorization', adminAuth).expect(200)).body.owner.email, contact.email);
  const secondVehicle = (await registerSecond({ wallet: owner.address, verified: true }).expect(201)).body;
  const sameReservation = (await registerSecond({ ...contact, email: 'adresse-tentee@example.invalid' }).expect(201)).body;
  assert.equal(sameReservation.reservationId, secondVehicle.reservationId);
  const secondRegistration = await (await registry.registerVehicle(secondVehicle.vehicleId, secondVehicle.plateCommitment, owner.address)).wait();
  const secondPassport = (await api.post('/api/v1/vehicles/reservations/' + secondVehicle.reservationId + '/confirm')
    .set('Authorization', adminAuth).send({ transactionHash: secondRegistration.hash }).expect(200)).body;
  assert.equal((await dashboard()).body.vehicles.length, 2);
  assert.equal((await personalProfile().expect(200)).body.owner.email, contact.email);

  const update = { name: 'Titulaire actualisé', email: 'actuel@example.invalid', phone: '+216 20 000 000',
    street: '5 rue de la Paix', city: 'Tunis', postalCode: '1000' };
  const saveProfile = data => api.put(prefix + '/profile').set('Authorization', ownerAuth).send(data);
  await saveProfile({ ...update, wallet: garage.address }).expect(400);
  await saveProfile({ name: update.name, email: '', phone: '' }).expect(400);
  const expected = { wallet: owner.address, ...update };
  assert.deepEqual((await saveProfile(update).expect(200)).body.owner, expected);
  assert.deepEqual((await personalProfile().expect(200)).body.owner, expected);
  assert.deepEqual((await api.get(ownerLookup).set('Authorization', adminAuth).expect(200)).body.owner, expected);
  const { unseal } = await import('../services/ownerIdentity.js');
  const postal = db.prepare('SELECT postal_address_encrypted FROM OWNERS WHERE wallet_address=?').pluck().get(owner.address);
  assert.ok(postal && !postal.includes(update.street));
  const contacts = db.prepare('SELECT encrypted_email FROM OWNER_CONTACTS WHERE owner_wallet=?').all(owner.address);
  assert.equal(contacts.length, 2);
  assert.ok(contacts.every(row => unseal(row.encrypted_email, owner.address + ':email') === update.email));
  const publicPassport = await api.get('/api/v1/vehicles/public/' + secondPassport.public_id).expect(200);
  for (const value of [update.name, update.email, update.phone, update.street]) {
    assert.ok(!JSON.stringify(publicPassport.body).includes(value));
  }

  await (await registry.authorizeGarage(garage.address)).wait();
  const session = await login(garage, 200);
  const garageAuth = 'Bearer ' + session.token;
  await api.get(prefix + '/profile').set('Authorization', garageAuth).expect(403);
  await api.put(prefix + '/profile').set('Authorization', garageAuth).send({ name: 'Garage', email: contact.email }).expect(403);
  const pdf = Buffer.from('%PDF-1.4\nFacture\n%%EOF');
  const { body: doc } = await api
    .post('/api/v1/documents')
    .set('Authorization', 'Bearer ' + session.token)
    .field('vehicleId', vehicleId)
    .field('description', 'Pièce privée')
    .attach('file', pdf, 'piece.pdf')
    .expect(201);
  await (await registry.connect(garage).submitMaintenance(vehicleId, 17200, 2, doc.documentHash)).wait();
  await syncFinalizedEvents();
  const requestPath = async () => prefix + '/requests/' + (await firstVehicle()).request.id;
  const first = await requestPath();
  const get = path => api.get(path).set('Authorization', ownerAuth);
  const post = (path, body) => api.post(path).set('Authorization', ownerAuth).send(body);
  await get(prefix + '/requests/' + randomUUID()).expect(404);
  for (const path of [first, first + '/document', first + '/status']) {
    await api.get(path).expect(401);
    await api.get(path).set('Authorization', garageAuth).expect(404);
  }
  await api.post(first + '/typed-data').set('Authorization', garageAuth).send({ decision: 1 }).expect(404);
  await api.post(first + '/submit').set('Authorization', garageAuth).send({ signature: '0x' + '00'.repeat(65) }).expect(404);
  assert.equal((await get(first).expect(200)).body.description, 'Pièce privée');
  assert.equal(sha256((await get(first + '/document').expect(200)).body), doc.documentHash);
  const { body: data } = await post(first + '/typed-data', { decision: 1 }).expect(200);
  assert.equal(data.value.mileage, '17200');
  const signed = await owner.signTypedData(data.domain, data.types, data.value);
  const submit = (signature) => post(first + '/submit', { signature });
  await submit(await garage.signTypedData(data.domain, data.types, data.value)).expect(403);
  await post(first + '/typed-data', { decision: 2, reason: 'Compteur différent' }).expect(200);
  await submit(signed).expect(403);
  const { body: current } = await post(first + '/typed-data', { decision: 1 }).expect(200);
  const sig = await owner.signTypedData(current.domain, current.types, current.value);

  await (await registry.setRelayer(relayer.address, false)).wait();
  const relayError = { error: 'Le relais AutoTrust doit être autorisé sur le registre par l’administrateur.' };
  await post(first + '/typed-data', { decision: 1 }).expect(503, relayError);
  await post(first + '/typed-data', { decision: 2, reason: 'Compteur différent' }).expect(503, relayError);
  await submit(sig).expect(503, relayError);
  assert.equal(db.prepare('SELECT COUNT(*) FROM RELAYER_TRANSACTIONS').pluck().get(), 0);
  await promisify(execFile)(process.execPath, ['scripts/authorizeRelayerLocal.js'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)), windowsHide: true, timeout: 15000,
  });
  assert.equal(await registry.authorizedRelayers(relayer.address), true);

  const { readRegistry } = await import('../services/contractService.js');
  const rpc = await readRegistry((_contract, node) => node);
  const outage = t.mock.method(rpc, 'send', async () => {
    throw new Error('Test: RPC indisponible');
  });
  try {
    await submit(sig).expect(503);
  } finally {
    outage.mock.restore();
  }
  assert.equal(db.prepare('SELECT COUNT(*) FROM RELAYER_TRANSACTIONS').pluck().get(), 0);
  await provider.send('hardhat_setBalance', [owner.address, '0x0']);
  const balance = await provider.getBalance(owner.address);
  assert.equal(balance, 0n);
  await provider.send('evm_setAutomine', [false]);
  try {
    const replies = await Promise.all([submit(sig), submit(sig)]);
    assert.ok(replies.every((r) => r.status === 202));
    const job = replies[0].body;
    assert.equal(job.status, 'pending');
    assert.deepEqual(replies[1].body, job);
    assert.equal(db.prepare('SELECT COUNT(*) FROM RELAYER_TRANSACTIONS').pluck().get(), 1);
    assert.equal((await get(first).expect(200)).body.processing.requestId, job.requestId);
    await get(first + '/document').expect(410);
    // Drop the mempool entry, then recover exclusively from the persisted outbox.
    await provider.send('hardhat_dropTransaction', [job.transactionHash]);
    await promisify(execFile)(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        "import {resumeRelays} from './services/relayerService.js'; await resumeRelays();",
      ],
      { cwd: fileURLToPath(new URL('..', import.meta.url)), windowsHide: true, timeout: 15000 },
    );
    assert.ok(await provider.getTransaction(job.transactionHash));
    await provider.send('evm_mine', []);
    const { body: done } = await get(first + '/status').expect(200);
    assert.equal(done.status, 'confirmed');
    const receipt = await provider.getTransactionReceipt(done.transactionHash);
    assert.equal(receipt.from, relayer.address);
    assert.equal(receipt.status, 1);
    assert.equal((await submit(sig)).body.transactionHash, done.transactionHash);
    assert.equal(db.prepare('SELECT encrypted_tx FROM RELAYER_TRANSACTIONS').pluck().get(), null);
    assert.equal(await provider.getBalance(owner.address), balance);
    assert.equal((await registry.getVehicleInfo(vehicleId)).lastMileage, 17200n);
    await syncFinalizedEvents();
    assert.equal(
      db.prepare('SELECT decision_hash FROM MAINTENANCE_RECORDS').pluck().get(),
      done.transactionHash,
    );
  } finally {
    await provider.send('evm_setAutomine', [true]);
  }
  await (await registry.connect(garage).submitMaintenance(vehicleId, 18000, 1, doc.documentHash)).wait();
  await syncFinalizedEvents();
  const second = await requestPath();
  const prep = (await post(second + '/typed-data', { decision: 1 }).expect(200)).body;
  const secondSig = await owner.signTypedData(prep.domain, prep.types, prep.value);
  await provider.send('evm_increaseTime', [1000]);
  await provider.send('evm_mine', []);
  await post(second + '/submit', { signature: secondSig }).expect(410);
  const renewed = (await post(second + '/typed-data', { decision: 1 }).expect(200)).body;
  await provider.send('evm_setAutomine', [false]);
  try {
    const reply = await post(second + '/submit', {
      signature: await owner.signTypedData(renewed.domain, renewed.types, renewed.value),
    }).expect(202);
    await provider.send('evm_increaseTime', [1000]);
    await provider.send('evm_mine', []);
    const result = (await get(second + '/status').expect(200)).body;
    assert.equal(result.status, 'failed');
    assert.equal((await provider.getTransactionReceipt(result.transactionHash)).status, 0);
    assert.equal((await registry.getMaintenanceRecord(vehicleId, 1)).status, 0n);
  } finally {
    await provider.send('evm_setAutomine', [true]);
  }
  const replacement = await requestPath();
  assert.notEqual(replacement, second);
  assert.equal((await get(replacement).expect(200)).body.recordIndex, '1');
  assert.equal(
    (await get(second).expect(200)).body.processing.status,
    'failed',
  );
  await provider.send('evm_increaseTime',[7*86400]);
  await provider.send('evm_mine',[]);
  const history = (await api.get('/api/v1/maintenance').query({garageWallet:garage.address})
    .set('Authorization','Bearer '+session.token).expect(200)).body.records;
  assert.equal(history.at(-1).status,'EXPIRED');
  assert.equal(history.at(-1).expirationNeedsEvent,true);
  assert.equal((await registry.getVehicleInfo(vehicleId)).lastMileage,17200n);
  assert.equal((await firstVehicle()).request, null);

  await (await registry.authorizeGarage(owner.address)).wait();
  const multiRole = await api.get('/api/v1/auth/me').set('Authorization', ownerAuth).expect(200);
  assert.deepEqual(multiRole.body.roles, ['GARAGE', 'OWNER']);

  assert.equal(await provider.send('evm_revert', [beforeRegistration]), true);
  const recoveredOwnerAuth = 'Bearer ' + (await login(owner, 200)).token;
  const recovered = path => api.get(path).set('Authorization', recoveredOwnerAuth);
  assert.deepEqual((await recovered('/api/v1/auth/me').expect(200)).body.roles, ['OWNER']);
  assert.deepEqual((await recovered(prefix + '/dashboard').expect(200)).body, { unverifiedCount: 2, vehicles: [] });
  assert.deepEqual((await recovered(prefix + '/profile').expect(200)).body.owner, expected);
  await recovered(first + '/status').expect(409);
});
