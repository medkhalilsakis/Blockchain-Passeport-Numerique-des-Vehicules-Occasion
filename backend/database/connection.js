import { randomUUID } from 'node:crypto';
import { registryAddress } from '../config/ethereum.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const databasePath = fileURLToPath(new URL('./autotrust.sqlite', import.meta.url));
const schemaUrl = new URL('./schema.sql', import.meta.url);
let connection;

export function getDatabase() {
  if (connection?.open) return connection;

  const schema = readFileSync(schemaUrl, 'utf8');
  const db = new Database(process.env.AUTOTRUST_DB_PATH || databasePath);
  try {
    db.pragma('foreign_keys = ON');
    const mode = db.prepare('PRAGMA journal_mode = WAL').pluck().get();
    if (mode !== 'wal') {
      throw new Error('Impossible d’activer le mode WAL.');
    }

    // SQLite exige une reconstruction pour changer la cible d’une clé étrangère.
    // Les autres connexions ne voient les changements qu’après le contrôle final.
    db.pragma('foreign_keys = OFF');
    db.transaction(() => {
      const rebuildDocuments = db.pragma('foreign_key_list(DOCUMENTS)').some(key => key.table === 'VEHICLES');
      if (rebuildDocuments) {
        if (!db.pragma('table_info(DOCUMENTS)').some(column => column.name === 'maintenance_description')) {
          db.exec('ALTER TABLE DOCUMENTS ADD COLUMN maintenance_description TEXT');
        }
        db.exec('CREATE TEMP TABLE saved_documents AS SELECT * FROM DOCUMENTS; DROP TABLE DOCUMENTS;');
      }
      const legacy = db.pragma('foreign_key_list(MAINTENANCE_RECORDS)')
        .some(key => key.table === 'VEHICLES');
      if (legacy) db.exec(`
        ALTER TABLE MAINTENANCE_RECORDS RENAME TO maintenance_before_indexing;
        DROP INDEX IF EXISTS idx_maintenance_vehicle;
        DROP INDEX IF EXISTS idx_maintenance_garage;
      `);
      db.exec(schema);
      if (rebuildDocuments) {
        const columns = 'id, vehicle_id, uploader_wallet, original_name, storage_name, document_hash, maintenance_description, mime_type, size_bytes, status, created_at';
        db.exec(`
          DROP TRIGGER match_document_after_upload;
          INSERT INTO REGISTRY_VEHICLES SELECT vehicle_id FROM VEHICLES WHERE 1 ON CONFLICT DO NOTHING;
          INSERT INTO DOCUMENTS (${columns}) SELECT ${columns} FROM saved_documents;
          DROP TABLE saved_documents;
        `);
        db.exec(schema);
      }
      if (legacy) db.exec(`
        INSERT INTO REGISTRY_VEHICLES (vehicle_id) SELECT vehicle_id FROM VEHICLES WHERE 1 ON CONFLICT DO NOTHING;
        INSERT INTO REGISTRY_GARAGES (wallet_address) SELECT wallet_address FROM GARAGES WHERE 1 ON CONFLICT DO NOTHING;
        INSERT INTO REGISTRY_VEHICLES(vehicle_id) SELECT DISTINCT vehicle_id FROM maintenance_before_indexing WHERE 1 ON CONFLICT DO NOTHING;
        INSERT INTO REGISTRY_GARAGES(wallet_address) SELECT DISTINCT garage_wallet FROM maintenance_before_indexing WHERE 1 ON CONFLICT DO NOTHING;
        INSERT INTO MAINTENANCE_RECORDS(id,vehicle_id,mileage,garage_wallet,maintenance_type,details_hash,transaction_hash,
          log_index,block_timestamp,description,document_id)
          SELECT id,vehicle_id,mileage,garage_wallet,maintenance_type,details_hash,transaction_hash,
            log_index,block_timestamp,description,document_id FROM maintenance_before_indexing;
        UPDATE sqlite_sequence SET seq = MAX(seq, COALESCE(
          (SELECT seq FROM sqlite_sequence WHERE name = 'maintenance_before_indexing'), 0))
          WHERE name = 'MAINTENANCE_RECORDS';
        DROP TABLE maintenance_before_indexing;
      `);
      if (!db.pragma('table_info(GARAGES)').some(column => column.name === 'status_block')) {
        db.exec('ALTER TABLE GARAGES ADD COLUMN status_block INTEGER');
      }
      if (!db.pragma('table_info(REGISTRY_GARAGES)').some(column => column.name === 'archived_at')) {
        db.exec('ALTER TABLE REGISTRY_GARAGES ADD COLUMN archived_at TEXT');
      }
      db.exec('INSERT INTO REGISTRY_GARAGES (wallet_address) SELECT wallet_address FROM GARAGES WHERE 1 ON CONFLICT DO NOTHING');
      if (!db.pragma('table_info(VEHICLES)').some(column => column.name === 'additional_info')) {
        db.exec('ALTER TABLE VEHICLES ADD COLUMN additional_info TEXT');
      }
      const garageColumns = new Set(db.pragma('table_info(GARAGES)').map(col => col.name));
      for (const column of ['street','city','business_phone','notes']) {
        if (!garageColumns.has(column)) db.exec('ALTER TABLE GARAGES ADD COLUMN '+column+' TEXT');
      }
      const columns = new Set(db.pragma('table_info(VEHICLES)').map(column => column.name));
      const additions = {
        owner_wallet: "TEXT COLLATE NOCASE", proposed_wallet: "TEXT COLLATE NOCASE",
        owner_acceptance_status: "TEXT NOT NULL DEFAULT 'unknown'", plate_encrypted: "TEXT",
        archived_at: "TEXT",
        public_id: "TEXT",
        registration_lookup_hash: "TEXT",
        plate_salt: "TEXT",
        plate_commitment: "TEXT",
        registry_address: "TEXT COLLATE NOCASE",
        reservation_id: "TEXT",
        expires_at: "INTEGER",
        status: "TEXT NOT NULL DEFAULT 'legacy_unmapped' CHECK(status IN ('legacy_unmapped','pending','confirmed'))",
      };
      for (const [name, definition] of Object.entries(additions)) {
        if (!columns.has(name)) db.exec(`ALTER TABLE VEHICLES ADD COLUMN ${name} ${definition}`);
      }
      if (!db.pragma('table_info(OWNERS)').some(column => column.name === 'postal_address_encrypted')) {
        db.exec('ALTER TABLE OWNERS ADD COLUMN postal_address_encrypted TEXT');
      }
      db.exec(`INSERT INTO OWNER_CONTACTS SELECT v.vehicle_id,o.wallet_address,o.email_encrypted,o.phone_encrypted,o.verification_status
        FROM VEHICLES v JOIN OWNERS o ON o.wallet_address=COALESCE(v.owner_wallet,v.proposed_wallet)
        WHERE 1 ON CONFLICT DO NOTHING`);
      const maintenanceColumns = new Set(db.pragma('table_info(MAINTENANCE_RECORDS)').map(col => col.name));
      for (const [name, type] of Object.entries({
        registry: 'TEXT COLLATE NOCASE', record_index: 'INTEGER', status: "TEXT NOT NULL DEFAULT 'HISTORICAL'",
        review_owner: 'TEXT COLLATE NOCASE', owner_decision_timestamp: 'INTEGER', decision_hash: 'TEXT',
        decision_wallet: 'TEXT COLLATE NOCASE', reason_hash: 'TEXT', baseline: 'TEXT',
      })) {
        if (!maintenanceColumns.has(name)) db.exec(`ALTER TABLE MAINTENANCE_RECORDS ADD COLUMN ${name} ${type}`);
      }
      db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_declaration ON MAINTENANCE_RECORDS(registry,vehicle_id,record_index)');
      const legacyAddress = process.env.LEGACY_CONTRACT_ADDRESS || registryAddress || null;
      const backfill = db.prepare('UPDATE VEHICLES SET public_id=?, registry_address=? WHERE vehicle_id=?');
      for (const row of db.prepare('SELECT vehicle_id FROM VEHICLES WHERE public_id IS NULL').all()) {
        backfill.run(randomUUID(), legacyAddress, row.vehicle_id);
      }
      db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_vehicle_public_id ON VEHICLES(public_id);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_vehicle_plate ON VEHICLES(registration_lookup_hash);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_vehicle_reservation ON VEHICLES(reservation_id);
      `);
      if ((rebuildDocuments || legacy) && db.pragma('foreign_key_check').length) {
        throw new Error('La migration SQLite a détecté des références invalides.');
      }
    }).immediate();
    db.pragma('foreign_keys = ON');
    connection = db;
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
