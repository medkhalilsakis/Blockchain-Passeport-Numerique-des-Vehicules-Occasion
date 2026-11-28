import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const databasePath = fileURLToPath(new URL('./autotrust.sqlite', import.meta.url));
const schemaUrl = new URL('./schema.sql', import.meta.url);
let connection;

export function getDatabase() {
  if (connection?.open) return connection;

  const schema = readFileSync(schemaUrl, 'utf8');
  const db = new Database(databasePath);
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
        INSERT INTO MAINTENANCE_RECORDS SELECT * FROM maintenance_before_indexing;
        UPDATE sqlite_sequence SET seq = MAX(seq, COALESCE(
          (SELECT seq FROM sqlite_sequence WHERE name = 'maintenance_before_indexing'), 0))
          WHERE name = 'MAINTENANCE_RECORDS';
        DROP TABLE maintenance_before_indexing;
      `);
      if (!db.pragma('table_info(GARAGES)').some(column => column.name === 'status_block')) {
        db.exec('ALTER TABLE GARAGES ADD COLUMN status_block INTEGER');
      }
      if (!db.pragma('table_info(VEHICLES)').some(column => column.name === 'additional_info')) {
        db.exec('ALTER TABLE VEHICLES ADD COLUMN additional_info TEXT');
      }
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
