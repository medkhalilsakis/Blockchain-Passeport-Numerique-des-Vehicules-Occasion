CREATE TABLE IF NOT EXISTS VEHICLES (
  vehicle_id TEXT PRIMARY KEY NOT NULL COLLATE NOCASE
    CHECK (
      length(vehicle_id) = 66
      AND vehicle_id GLOB '0x*'
      AND substr(vehicle_id, 3) NOT GLOB '*[^0-9a-fA-F]*'
      AND instr(vehicle_id, char(0)) = 0
    ),
  brand TEXT NOT NULL,
  model TEXT NOT NULL,
  year INTEGER,
  transaction_hash TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS GARAGES (
  wallet_address TEXT PRIMARY KEY NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  status_block INTEGER
);

CREATE TABLE IF NOT EXISTS DOCUMENTS (
  id TEXT PRIMARY KEY NOT NULL,
  vehicle_id TEXT COLLATE NOCASE REFERENCES VEHICLES(vehicle_id),
  uploader_wallet TEXT NOT NULL COLLATE NOCASE,
  original_name TEXT NOT NULL,
  storage_name TEXT NOT NULL,
  document_hash TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS MAINTENANCE_RECORDS (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id TEXT NOT NULL COLLATE NOCASE REFERENCES VEHICLES(vehicle_id),
  mileage INTEGER NOT NULL,
  garage_wallet TEXT NOT NULL COLLATE NOCASE REFERENCES GARAGES(wallet_address),
  maintenance_type INTEGER NOT NULL,
  details_hash TEXT NOT NULL,
  transaction_hash TEXT NOT NULL COLLATE NOCASE,
  log_index INTEGER NOT NULL,
  block_timestamp INTEGER NOT NULL,
  description TEXT,
  document_id TEXT REFERENCES DOCUMENTS(id),
  UNIQUE (transaction_hash, log_index)
);

CREATE TABLE IF NOT EXISTS WALLET_NONCES (
  wallet_address TEXT PRIMARY KEY NOT NULL COLLATE NOCASE,
  nonce TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_documents_vehicle ON DOCUMENTS(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_maintenance_vehicle ON MAINTENANCE_RECORDS(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_maintenance_garage ON MAINTENANCE_RECORDS(garage_wallet);
