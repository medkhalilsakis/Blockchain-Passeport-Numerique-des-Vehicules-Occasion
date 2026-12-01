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
  owner_wallet TEXT COLLATE NOCASE,
  proposed_wallet TEXT COLLATE NOCASE,
  owner_acceptance_status TEXT NOT NULL DEFAULT 'unknown',
  plate_encrypted TEXT,
  status TEXT NOT NULL DEFAULT 'legacy_unmapped' CHECK(status IN ('legacy_unmapped','pending','confirmed'))
);

CREATE TABLE IF NOT EXISTS GARAGES (
  wallet_address TEXT PRIMARY KEY NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  status_block INTEGER,
  street TEXT, city TEXT, business_phone TEXT, notes TEXT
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
  status_block INTEGER,
  archived_at TEXT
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
  registry TEXT COLLATE NOCASE,
  record_index INTEGER,
  status TEXT NOT NULL DEFAULT 'HISTORICAL',
  review_owner TEXT COLLATE NOCASE,
  owner_decision_timestamp INTEGER,
  decision_hash TEXT,
  decision_wallet TEXT COLLATE NOCASE,
  reason_hash TEXT,
  baseline TEXT,
  UNIQUE (transaction_hash, log_index)
);

CREATE TABLE IF NOT EXISTS WALLET_NONCES (
  wallet_address TEXT PRIMARY KEY NOT NULL COLLATE NOCASE,
  nonce TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS MAINTENANCE_REQUESTS (
  id TEXT PRIMARY KEY NOT NULL,
  registry_address TEXT NOT NULL COLLATE NOCASE,
  document_id TEXT NOT NULL REFERENCES DOCUMENTS(id),
  mileage TEXT NOT NULL,
  maintenance_type INTEGER NOT NULL CHECK (maintenance_type BETWEEN 0 AND 5),
  review_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_requests_document ON MAINTENANCE_REQUESTS(document_id, registry_address);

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

CREATE TABLE IF NOT EXISTS OWNERS (
  id INTEGER PRIMARY KEY, wallet_address TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name TEXT NOT NULL, email_encrypted TEXT NOT NULL, phone_encrypted TEXT,
  postal_address_encrypted TEXT,
  verification_status TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS NOTIFICATIONS (
  id INTEGER PRIMARY KEY, registry TEXT NOT NULL COLLATE NOCASE, recipient_wallet TEXT NOT NULL COLLATE NOCASE,
  vehicle_id TEXT NOT NULL REFERENCES REGISTRY_VEHICLES(vehicle_id), maintenance_id INTEGER REFERENCES MAINTENANCE_RECORDS(id),
  notification_type TEXT NOT NULL, title TEXT NOT NULL, message TEXT NOT NULL,
  tx TEXT NOT NULL, log_index INTEGER NOT NULL, is_read INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, UNIQUE(registry,tx,log_index,recipient_wallet)
);
CREATE INDEX IF NOT EXISTS idx_notification_wallet ON NOTIFICATIONS(registry,recipient_wallet,id DESC);
CREATE TABLE IF NOT EXISTS NOTIFICATION_DELIVERIES (
  id INTEGER PRIMARY KEY, notification_id INTEGER NOT NULL REFERENCES NOTIFICATIONS(id), channel TEXT NOT NULL,
  delivery_status TEXT NOT NULL, attempt_count INTEGER NOT NULL DEFAULT 0, next_attempt INTEGER DEFAULT 0,
  sent_at INTEGER, error_message TEXT, UNIQUE(notification_id,channel)
);
CREATE TABLE IF NOT EXISTS DISPUTE_REASONS (
  record_id INTEGER NOT NULL REFERENCES MAINTENANCE_RECORDS(id), reason_hash TEXT NOT NULL, reason TEXT NOT NULL,
  author TEXT NOT NULL COLLATE NOCASE, PRIMARY KEY(record_id,reason_hash,author)
);

CREATE TABLE IF NOT EXISTS OWNER_CONTACTS (
  vehicle_id TEXT NOT NULL COLLATE NOCASE, owner_wallet TEXT NOT NULL COLLATE NOCASE,
  encrypted_email TEXT, encrypted_phone TEXT, verification_status TEXT NOT NULL,
  PRIMARY KEY(vehicle_id,owner_wallet)
);
CREATE INDEX IF NOT EXISTS idx_owner_contact_wallet ON OWNER_CONTACTS(owner_wallet);
CREATE TABLE IF NOT EXISTS OWNER_NOTIFICATIONS (
  id TEXT PRIMARY KEY, notification_id INTEGER NOT NULL UNIQUE REFERENCES NOTIFICATIONS(id),
  vehicle_id TEXT NOT NULL, record_index INTEGER NOT NULL, registry TEXT NOT NULL COLLATE NOCASE,
  owner_wallet TEXT NOT NULL COLLATE NOCASE, submission_hash TEXT NOT NULL,
  token_hash TEXT UNIQUE, expires_at INTEGER NOT NULL, used_at INTEGER, created_at INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE TABLE IF NOT EXISTS OWNER_DECISIONS (
  id TEXT PRIMARY KEY, notification_id TEXT NOT NULL UNIQUE REFERENCES OWNER_NOTIFICATIONS(id), registry TEXT NOT NULL COLLATE NOCASE,
  chain_id INTEGER NOT NULL, vehicle_id TEXT NOT NULL, record_index INTEGER NOT NULL, owner_wallet TEXT NOT NULL,
  decision INTEGER NOT NULL CHECK(decision IN (1,2)), reason_hash TEXT NOT NULL, eip712_nonce TEXT NOT NULL,
  typed_data TEXT NOT NULL, signature_status TEXT NOT NULL DEFAULT 'awaiting', relay_transaction_hash TEXT,
  decision_status TEXT NOT NULL DEFAULT 'prepared', created_at INTEGER NOT NULL DEFAULT(unixepoch()), confirmed_at INTEGER
);
CREATE TABLE IF NOT EXISTS RELAYER_TRANSACTIONS (
  id INTEGER PRIMARY KEY, request_id TEXT NOT NULL UNIQUE REFERENCES OWNER_DECISIONS(id), registry TEXT NOT NULL COLLATE NOCASE,
  chain_id INTEGER NOT NULL,relayer TEXT NOT NULL,nonce INTEGER NOT NULL,transaction_hash TEXT NOT NULL UNIQUE,
  encrypted_tx TEXT,status TEXT NOT NULL DEFAULT 'pending',retry_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT(unixepoch()),updated_at INTEGER NOT NULL DEFAULT(unixepoch()),UNIQUE(chain_id,relayer,nonce)
);

CREATE TABLE IF NOT EXISTS AUDIT_LOGS (
  id INTEGER PRIMARY KEY, registry TEXT NOT NULL, tx TEXT NOT NULL, log_index INTEGER NOT NULL,
  action TEXT NOT NULL, block_number INTEGER NOT NULL, UNIQUE(registry,tx,log_index)
);
