import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { id, ZeroHash } from 'ethers';
import request from 'supertest';
import { startPlateNetwork } from '../test-support/plateNetwork.js';

test('catalogue administrateur paginé, matricule vérifiée, identifiant et garage intervenant', async t => {
  const { app, admin, garage, owner, registry, relayer, db } = await startPlateNetwork(t);
  const api = request(app);
  const path = '/api/v1/admin/vehicles';
  async function login(signer) {
    const address = signer.address;
    const { body: challenge } = await api.post('/api/v1/auth/nonce').send({ address }).expect(200);
    const signature = await signer.signMessage(challenge.message);
    const { body } = await api.post('/api/v1/auth/verify').send({ address, signature }).expect(200);
    return 'Bearer ' + body.token;
  }
  await api.get(path).expect(401);
  const token = await login(admin);
  const list = (query = {}) => api.get(path).set('Authorization', token).query(query);
  const input = { owner:{wallet:owner.address,name:'Titulaire test',email:'titulaire@example.invalid',verified:true}, registrationNumber: '230TUN2384', brand: 'Renault', model: 'Clio', year: 2021 };
  const { body: reserved } = await api.post('/api/v1/vehicles/reservations').set('Authorization', token).send(input).expect(201);
  assert.equal((await list().expect(200)).body.total, 0);
  assert.equal((await list({ q: reserved.vehicleId }).expect(200)).body.total, 0);
  const receipt = await (await registry.registerVehicle(reserved.vehicleId, reserved.plateCommitment, owner.address)).wait();
  await api.post('/api/v1/vehicles/reservations/' + reserved.reservationId + '/confirm')
    .set('Authorization', token).send({ transactionHash: receipt.hash }).expect(200);
  const garageAuthorization = await (await registry.authorizeGarage(garage.address)).wait();
  const garageData = { walletAddress: garage.address, name: 'Atelier test' };
  await api.post('/api/v1/admin/garages').set('Authorization', token)
    .send({ ...garageData, transactionHash: garageAuthorization.hash }).expect(201);
  assert.equal((await list({ownership:'OWNER_PENDING'}).expect(200)).body.total,0);
  assert.equal((await list({ownership:'OWNER_CONFIRMED'}).expect(200)).body.total,1);
  const garageToken = await login(garage);
  await api.get(path).set('Authorization', garageToken).expect(403);
  const {types}=await import("../services/eip712Service.js");
  for (const mileage of [8000, 9000]) {
    const hash = id(String(mileage));
    const index = await registry.getMaintenanceCount(reserved.vehicleId);
    await (await registry.connect(garage).submitMaintenance(reserved.vehicleId,mileage,1,hash)).wait();
    const domain={name:'AutoTrust',version:'1',chainId:31337,verifyingContract:registry.target};
    const value={vehicleId:reserved.vehicleId,recordIndex:index,mileage,garage:garage.address,maintenanceType:1,detailsHash:hash,
      decision:1,reasonHash:ZeroHash,nonce:0,deadline:Math.floor(Date.now()/1000)+900};
    const sig=await owner.signTypedData(domain,types,value);
    await (await registry.connect(relayer).approveMaintenanceBySig(value,sig)).wait();
  }
  const { startBlockchainListener, stopBlockchainListener } = await import('../services/blockchainListener.js');
  try { await startBlockchainListener(); } finally { await stopBlockchainListener(); }
  for (const q of ['230-tun 2384', reserved.vehicleId.toUpperCase(), garage.address]) {
    const { body } = await list({ q }).expect(200);
    assert.equal(body.total, 1);
    assert.equal(body.vehicles[0].ownershipStatus,'OWNER_CONFIRMED');
    assert.equal(body.vehicles[0].registrationNumber,'230TUN2384');
    assert.equal(body.vehicles[0].ownerWallet,owner.address);
    assert.equal(body.vehicles[0].vehicleId, reserved.vehicleId);
  }
  assert.equal((await list({ q: admin.address }).expect(200)).body.total, 0);
  assert.equal((await list({ q: 'INCONNU' }).expect(200)).body.total, 0);
  await list({ q: '0x' + 'A'.repeat(39) }).expect(400);
  await list({ page: -1 }).expect(400);
  const legacy = db.prepare('INSERT INTO VEHICLES (vehicle_id,public_id,brand,model,year) VALUES (?,?,?,?,?)');
  for (let n = 0; n < 20; n++) legacy.run(id('archive' + n), randomUUID(), 'Renault', 'Clio', 2019);
  const first = (await list().expect(200)).body;
  const second = (await list({ page: 2 }).expect(200)).body;
  assert.equal(first.total, 21);
  assert.equal(first.vehicles.length, 20);
  assert.equal(second.vehicles.length, 1);
  assert.ok(!first.vehicles.some(vehicle => vehicle.public_id === second.vehicles[0].public_id));
  assert.equal((await list({ q: id('archive0') }).expect(200)).body.vehicles[0].status, 'legacy_unmapped');
  db.prepare('UPDATE VEHICLES SET plate_commitment=? WHERE vehicle_id=?').run(id('autre'), reserved.vehicleId);
  await list({ q: input.registrationNumber }).expect(409);
  db.prepare('UPDATE VEHICLES SET plate_commitment=? WHERE vehicle_id=?').run(reserved.plateCommitment, reserved.vehicleId);

  const url = path + '/' + (await list({ q: reserved.vehicleId })).body.vehicles[0].public_id;
  const contact = {...input.owner,email:'contact@example.invalid'};
  await api.put(url+'/owner-contact').set('Authorization',garageToken).send(contact).expect(403);
  await api.put(url+'/owner-contact').set('Authorization',token).send({...contact,wallet:garage.address}).expect(409);
  await api.put(url+'/owner-contact').set('Authorization',token).send(contact).expect(204);
  const {unseal}=await import('../services/ownerIdentity.js');
  const encrypted=db.prepare('SELECT encrypted_email FROM OWNER_CONTACTS WHERE vehicle_id=? AND owner_wallet=?').pluck().get(reserved.vehicleId,owner.address);
  assert.equal(unseal(encrypted,owner.address+':email'),contact.email);
  const passport = url.replace('/admin/vehicles/', '/vehicles/public/');
  const history = (await api.get(passport+'/history').expect(200)).body;
  assert.equal(history.total,'2');
  assert.deepEqual(history.records.map(row=>row.status),['APPROVED','APPROVED']);
  assert.deepEqual((await api.get(passport+'/history').query({offset:2}).expect(200)).body.records,[]);
  const patch = changes => api.patch(url).set('Authorization', token).send(changes);
  await api.patch(url).send({ model: 'Clio V' }).expect(401);
  await api.delete(url).expect(401);
  await api.patch(url).set('Authorization', garageToken).send({ model: 'Clio V' }).expect(403);
  await api.delete(url).set('Authorization', garageToken).expect(403);
  for (const data of [{}, { model: '' }, { year: 1800 }, { model: 'Clio 230-TUN 2384' },
    { brand: '1HGCM82633A004352' }, { registrationNumber: 'AB123CD' }, { vehicleId: id('alt') }]) {
    await patch(data).expect(400);
  }
  await patch({ model: 'Clio V', year: 2022 }).expect(204);
  const updated = (await api.get(passport).expect(200)).body;
  assert.deepEqual([updated.brand, updated.model, updated.year], ['Renault', 'Clio V', 2022]);
  assert.equal((await list({ q: input.registrationNumber })).body.vehicles[0].model, 'Clio V');
  await api.delete(url).set('Authorization', token).expect(204);
  await api.delete(url).set('Authorization', token).expect(204);
  await patch({ year: 2023 }).expect(404);
  await api.get(passport).expect(404);
  await api.get('/api/v1/vehicles/' + reserved.vehicleId).expect(404);
  await api.get('/api/v1/vehicles/lookup').query({ registrationNumber: input.registrationNumber }).expect(404);
  for (const q of [reserved.vehicleId, input.registrationNumber, garage.address]) assert.equal((await list({ q })).body.total, 0);
  const dashboard = (await api.get('/api/v1/admin/dashboard').set('Authorization', token).expect(200)).body;
  assert.equal(dashboard.vehicles, 20);
  assert.equal(dashboard.recentMaintenance.length, 2);
  assert.ok(dashboard.recentMaintenance.every(row => row.public_id === null));
  assert.equal((await registry.getVehicleInfo(reserved.vehicleId)).lastMileage, 9000n);
  await api.post('/api/v1/vehicles/reservations').set('Authorization', token).send(input).expect(409);
  await api.post('/api/v1/vehicles/reservations/' + reserved.reservationId + '/confirm')
    .set('Authorization', token).send({ transactionHash: receipt.hash }).expect(404);

  const garageUrl = '/api/v1/admin/garages/' + garage.address;
  const remove = () => api.delete(garageUrl).set('Authorization', token);
  await api.delete(garageUrl).expect(401);
  await api.delete(garageUrl).set('Authorization', garageToken).expect(403);
  await remove().expect(409);
  const revocation = await (await registry.revokeGarage(garage.address)).wait();
  await remove().send({ transactionHash: garageAuthorization.hash }).expect(422);
  await remove().send({ transactionHash: revocation.hash }).expect(204);
  await remove().expect(204);

  const garageList = () => api.get('/api/v1/admin/garages').set('Authorization', token).expect(200);
  const hasGarage = response => response.body.some(row => row.walletAddress === garage.address);
  assert.equal(hasGarage(await garageList()), false);
  assert.equal(hasGarage(await api.get('/api/v1/garages').expect(200)), false);
  assert.equal((await api.get('/api/v1/admin/dashboard').set('Authorization', token).expect(200)).body.registeredGarages, 0);
  const indexedHistory = (await api.get('/api/v1/maintenance/' + reserved.vehicleId).expect(200)).body.records;
  assert.equal(indexedHistory.length, 2);
  assert.ok(indexedHistory.every(record => record.garageName === garageData.name));

  const authorization = await (await registry.authorizeGarage(garage.address)).wait();
  await remove().send({ transactionHash: revocation.hash }).expect(409);
  assert.equal(hasGarage(await garageList()), true);
  await api.post('/api/v1/admin/garages').set('Authorization', token)
    .send({ ...garageData, transactionHash: authorization.hash }).expect(201);
  assert.equal(db.prepare('SELECT archived_at FROM REGISTRY_GARAGES WHERE wallet_address=?').pluck().get(garage.address), null);

  await (await registry.revokeGarage(garage.address)).wait();
  await remove().expect(204);
  assert.equal(hasGarage(await garageList()), false);
});
