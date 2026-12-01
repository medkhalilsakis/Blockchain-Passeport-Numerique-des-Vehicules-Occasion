import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { AbiCoder, ContractFactory, id, ZeroAddress } from 'ethers';
import request from 'supertest';
import { startPlateNetwork } from '../test-support/plateNetwork.js';

test('un passeport du registre précédent reste consultable par plaque et par lien', async t => {
  const { app, registry, admin, db } = await startPlateNetwork(t);
  const path = new URL('../../blockchain/ignition/deployments/plates-31337-v2/journal.jsonl', import.meta.url);
  const journal = (await readFile(path, 'utf8')).trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
  const args = journal.find(entry => entry.constructorArgs).constructorArgs;
  const data = journal.find(entry => entry.networkInteraction?.data).networkInteraction.data;
  const suffix = AbiCoder.defaultAbiCoder().encode(['address', 'address[]'], args).slice(2);
  assert.ok(data.endsWith(suffix));
  const factory = new ContractFactory([
    'constructor(address,address[])', 'function registerVehicle(bytes32,bytes32)',
    'function authorizeGarage(address)', 'function addMaintenance(bytes32,uint256,uint8,bytes32)',
    'function getMaintenanceCount(bytes32) view returns(uint256)',
  ], data.slice(0, -suffix.length), admin);
  const archive = await factory.deploy(ZeroAddress, []);
  await archive.waitForDeployment();
  const { generatePlateSalt, plateCommitment, lookupHash, encryptSalt } = await import('../services/plateCrypto.js');
  const publicId = randomUUID();
  const vehicle = id('archive véhicule');
  const plate = 'DEMO123';
  const salt = generatePlateSalt();
  const commitment = plateCommitment(plate, salt);
  const lookup = lookupHash(plate);
  const binding = JSON.stringify([publicId, vehicle, lookup, commitment, archive.target]);
  await (await archive.registerVehicle(vehicle, commitment)).wait();
  await (await archive.authorizeGarage(admin.address)).wait();
  await (await archive.addMaintenance(vehicle, 17000, 0, id('ancienne facture'))).wait();
  db.prepare(`INSERT INTO VEHICLES(vehicle_id,public_id,brand,model,status,registration_lookup_hash,
    plate_salt,plate_commitment,registry_address) VALUES(?,?,'Test','Archive','confirmed',?,?,?,?)`)
    .run(vehicle, publicId, lookup, encryptSalt(salt, binding), commitment, archive.target);
  const api = request(app);
  const passport = '/api/v1/vehicles/public/' + publicId;
  await api.get(passport).expect(409);
  process.env.PLATE_REGISTRY_ARCHIVES = archive.target;
  assert.equal((await api.get(passport).expect(200)).body.contractAddress, archive.target);
  assert.equal((await api.get('/api/v1/vehicles/lookup').query({ registrationNumber: plate }).expect(200)).body.public_id, publicId);
  assert.equal(await archive.getMaintenanceCount(vehicle), 1n);
  assert.deepEqual(Array.from(await registry.getOwnedVehicles(admin.address)), []);
});
