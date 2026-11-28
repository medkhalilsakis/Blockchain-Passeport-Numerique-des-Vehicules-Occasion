import { getDatabase } from './connection.js';

try {
  const db = getDatabase();
  const path = db.name;
  db.close();
  console.info(`Base AutoTrust initialisée dans ${path}.`);
} catch (error) {
  console.error('Échec de l’initialisation SQLite.', error.message);
  process.exitCode = 1;
}
