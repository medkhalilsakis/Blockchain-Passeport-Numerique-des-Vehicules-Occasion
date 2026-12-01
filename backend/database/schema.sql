CREATE TABLE IF NOT EXISTS OWNER_PROFILES (
  wallet_address TEXT PRIMARY KEY NOT NULL COLLATE NOCASE,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL
);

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
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  additional_info TEXT,
  archived_at TEXT,
  public_id TEXT,
  registration_lookup_hash TEXT,
  plate_salt TEXT,
  plate_commitment TEXT,
  registry_address TEXT COLLATE NOCASE,
  reservation_id TEXT,
  expires_at INTEGER,
  status TEXT NOT NULL DEFAULT 'legacy_unmapped' CHECK(status IN ('legacy_unmapped','pending','confirmed'))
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
  vehicle_id TEXT COLLATE NOCASE REFERENCES REGISTRY_VEHICLES(vehicle_id),
  uploader_wallet TEXT NOT NULL COLLATE NOCASE,
  original_name TEXT NOT NULL,
  storage_name TEXT NOT NULL,
  document_hash TEXT NOT NULL UNIQUE,
  maintenance_description TEXT,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- Identités nécessaires à l'historique, même avant la saisie des fiches métier.
CREATE TABLE IF NOT EXISTS REGISTRY_VEHICLES (
  vehicle_id TEXT PRIMARY KEY NOT NULL COLLATE NOCASE
);
CREATE TABLE IF NOT EXISTS REGISTRY_GARAGES (
  wallet_address TEXT PRIMARY KEY NOT NULL COLLATE NOCASE,
  status TEXT,
  status_block INTEGER
);
CREATE TRIGGER IF NOT EXISTS register_vehicle_identity AFTER INSERT ON VEHICLES BEGIN
  INSERT INTO REGISTRY_VEHICLES VALUES (NEW.vehicle_id) ON CONFLICT DO NOTHING;
END;
CREATE TRIGGER IF NOT EXISTS register_garage_identity AFTER INSERT ON GARAGES BEGIN
  INSERT INTO REGISTRY_GARAGES (wallet_address) VALUES (NEW.wallet_address) ON CONFLICT DO NOTHING;
END;

CREATE TABLE IF NOT EXISTS BLOCKCHAIN_EVENTS (
  transaction_hash TEXT NOT NULL COLLATE NOCASE,
  log_index INTEGER NOT NULL,
  chain_id INTEGER NOT NULL,
  contract_address TEXT NOT NULL COLLATE NOCASE,
  block_number INTEGER NOT NULL,
  block_hash TEXT NOT NULL,
  event_name TEXT NOT NULL,
  args_json TEXT NOT NULL,
  PRIMARY KEY (transaction_hash, log_index)
);

CREATE TABLE IF NOT EXISTS MAINTENANCE_RECORDS (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id TEXT NOT NULL COLLATE NOCASE REFERENCES REGISTRY_VEHICLES(vehicle_id),
  mileage INTEGER NOT NULL,
  garage_wallet TEXT NOT NULL COLLATE NOCASE REFERENCES REGISTRY_GARAGES(wallet_address),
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
CREATE INDEX IF NOT EXISTS idx_maintenance_recent ON MAINTENANCE_RECORDS(block_timestamp DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_maintenance_document_hash ON MAINTENANCE_RECORDS(vehicle_id, details_hash COLLATE NOCASE);

CREATE TRIGGER IF NOT EXISTS match_document_after_upload AFTER INSERT ON DOCUMENTS
WHEN EXISTS (SELECT 1 FROM MAINTENANCE_RECORDS
             WHERE vehicle_id = NEW.vehicle_id AND garage_wallet = NEW.uploader_wallet AND details_hash = NEW.document_hash COLLATE NOCASE)
BEGIN
  UPDATE MAINTENANCE_RECORDS SET document_id = NEW.id, description = COALESCE(description, NEW.maintenance_description)
    WHERE vehicle_id = NEW.vehicle_id AND garage_wallet = NEW.uploader_wallet AND details_hash = NEW.document_hash COLLATE NOCASE;
  UPDATE DOCUMENTS SET status = 'confirmed' WHERE id = NEW.id;
END;
