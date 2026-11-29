BEGIN;
-- Draft for review and staging only; not applied to any existing database.
CREATE TABLE accounts (
 id uuid PRIMARY KEY,
 legacy_wp_user_id bigint UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE price_alerts (
 id uuid PRIMARY KEY,
 account_id uuid NOT NULL REFERENCES accounts(id),
 symbol text NOT NULL CHECK (symbol ~ '^[A-Z0-9]{2,20}USDT$'),
 price_kind text NOT NULL CHECK (price_kind IN ('LAST_PRICE','MARK_PRICE')),
 condition text NOT NULL CHECK (condition IN ('ABOVE','BELOW')),
 target numeric(48,24) NOT NULL CHECK (target>0),
 revision bigint NOT NULL DEFAULT 1 CHECK (revision>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 fired_at timestamptz,
 fired_price numeric(48,24) CHECK (fired_price>0)
);
CREATE INDEX price_alerts_active ON price_alerts(symbol) WHERE fired_at IS NULL;
CREATE TABLE devices (
 id uuid PRIMARY KEY,
 account_id uuid NOT NULL REFERENCES accounts(id),
 platform text NOT NULL CHECK (platform IN ('android','web')),
 created_at timestamptz NOT NULL DEFAULT now(),
 revoked_at timestamptz,
 token_ciphertext bytea
);
CREATE TABLE alert_events (
 id uuid PRIMARY KEY,
 alert_id uuid NOT NULL REFERENCES price_alerts(id),
 alert_revision bigint NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(alert_id,alert_revision)
);
CREATE TABLE delivery_outbox (
 event_id uuid NOT NULL REFERENCES alert_events(id),
 device_id uuid NOT NULL REFERENCES devices(id),
 attempts integer NOT NULL DEFAULT 0 CHECK (attempts>=0),
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 delivered_at timestamptz,
 PRIMARY KEY(event_id,device_id)
);
CREATE INDEX delivery_outbox_pending ON delivery_outbox(next_attempt_at) WHERE delivered_at IS NULL;
COMMIT;
