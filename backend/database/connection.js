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

    db.transaction(() => {
      db.exec(schema);
      if (!db.pragma('table_info(GARAGES)').some(column => column.name === 'status_block')) {
        db.exec('ALTER TABLE GARAGES ADD COLUMN status_block INTEGER');
      }
    }).immediate();
    connection = db;
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
