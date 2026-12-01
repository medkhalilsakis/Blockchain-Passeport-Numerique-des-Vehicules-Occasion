import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { id } from 'ethers';

test('la migration préserve les anciennes fiches, les interventions et leurs références publiques', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'autotrust-migration-'));
  const filename = join(dir, 'old.sqlite');
  const old = new Database(filename);
  const vehicleId = id('ancien véhicule');
  const garageWallet = '0x' + '1'.repeat(40);
  old.exec(`CREATE TABLE VEHICLES (vehicle_id TEXT PRIMARY KEY COLLATE NOCASE, brand TEXT NOT NULL,
    model TEXT NOT NULL, year INTEGER, transaction_hash TEXT, created_at TEXT);
    CREATE TABLE REGISTRY_GARAGES (wallet_address TEXT PRIMARY KEY NOT NULL COLLATE NOCASE, status TEXT, status_block INTEGER);
    CREATE TABLE MAINTENANCE_RECORDS (id INTEGER PRIMARY KEY AUTOINCREMENT, vehicle_id TEXT REFERENCES VEHICLES(vehicle_id),
    mileage INTEGER, garage_wallet TEXT, maintenance_type INTEGER, details_hash TEXT, transaction_hash TEXT, log_index INTEGER,
    block_timestamp INTEGER, description TEXT, document_id TEXT, UNIQUE(transaction_hash, log_index));`);
  old.prepare('INSERT INTO VEHICLES VALUES (?,?,?,?,?,?)').run(vehicleId, 'Renault', 'Clio', 2019, id('ancienne transaction'), '2023-01-01');
  old.prepare('INSERT INTO REGISTRY_GARAGES VALUES (?,?,?)').run(garageWallet, 'authorized', 1);
  old.prepare('INSERT INTO MAINTENANCE_RECORDS VALUES (1,?,12500,?,0,?,?,0,1,NULL,NULL)')
    .run(vehicleId, garageWallet, id('facture'), id('intervention'));
  old.close();
  process.env.AUTOTRUST_DB_PATH = filename;
  process.env.LEGACY_CONTRACT_ADDRESS = '0x' + '2'.repeat(40);
  const { getDatabase } = await import('../database/connection.js');
  t.after(async () => {
    getDatabase().close();
    for (const suffix of ['', '-wal', '-shm']) await rm(filename + suffix, { force: true });
    await rmdir(dir);
  });
  const row = getDatabase().prepare('SELECT * FROM VEHICLES').get();
  assert.equal(row.status, 'legacy_unmapped');
  assert.equal(row.plate_salt, null);
  assert.equal(row.registration_lookup_hash, null);
  assert.equal(row.registry_address, process.env.LEGACY_CONTRACT_ADDRESS);
  assert.equal(row.created_at, '2023-01-01');
  assert.match(row.public_id, /^[a-f0-9-]{36}$/);
  getDatabase().close();
  const db = getDatabase();
  assert.equal(db.prepare('SELECT public_id FROM VEHICLES').pluck().get(), row.public_id);
  assert.equal(db.prepare('SELECT mileage FROM MAINTENANCE_RECORDS WHERE vehicle_id=?').pluck().get(vehicleId), 12500);
  assert.deepEqual(db.prepare('SELECT status, archived_at FROM REGISTRY_GARAGES WHERE wallet_address=?').get(garageWallet),
    { status: 'authorized', archived_at: null });
  assert.deepEqual(db.pragma('foreign_key_check'), []);
});
