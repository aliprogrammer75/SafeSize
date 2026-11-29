import pg from "pg";
import { randomUUID } from "node:crypto";
import type { Quote } from "./market.js";
const {Pool}=pg;
export const pool=process.env.DATABASE_URL?new Pool({connectionString:process.env.DATABASE_URL,max:4,connectionTimeoutMillis:5000,statement_timeout:10000}):null;
export async function migrate(){
 if(!pool)return;
 const c=await pool.connect();
 try{
 await c.query("BEGIN");
 await c.query("SELECT pg_advisory_xact_lock(21402201)");
 await c.query(`
 CREATE TABLE IF NOT EXISTS ss_accounts(id uuid PRIMARY KEY, legacy_wp_id bigint UNIQUE, created_at timestamptz NOT NULL DEFAULT now());
 CREATE TABLE IF NOT EXISTS ss_alerts(id uuid PRIMARY KEY, account_id uuid NOT NULL REFERENCES ss_accounts(id), symbol text NOT NULL CHECK(symbol ~ '^[A-Z0-9]{2,20}USDT$'), kind text NOT NULL CHECK(kind IN ('LAST_PRICE','MARK_PRICE')), condition text NOT NULL CHECK(condition IN ('ABOVE','BELOW')), target numeric(48,24) NOT NULL CHECK(target>0), revision bigint NOT NULL DEFAULT 1, fired_at timestamptz, fired_price numeric(48,24));
 CREATE INDEX IF NOT EXISTS ss_active_alerts ON ss_alerts(symbol) WHERE fired_at IS NULL;
 CREATE TABLE IF NOT EXISTS ss_devices(id uuid PRIMARY KEY,account_id uuid NOT NULL REFERENCES ss_accounts(id),platform text NOT NULL CHECK(platform IN ('android','web')),credential_ciphertext bytea,revoked_at timestamptz);
 CREATE TABLE IF NOT EXISTS ss_events(id uuid PRIMARY KEY,alert_id uuid NOT NULL REFERENCES ss_alerts(id),revision bigint NOT NULL,price numeric(48,24) NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(alert_id,revision));
 CREATE TABLE IF NOT EXISTS ss_outbox(event_id uuid NOT NULL REFERENCES ss_events(id),device_id uuid NOT NULL REFERENCES ss_devices(id),attempts int NOT NULL DEFAULT 0,next_attempt_at timestamptz NOT NULL DEFAULT now(),delivered_at timestamptz,PRIMARY KEY(event_id,device_id));
 `);
 await c.query("COMMIT");
 }catch(e){await c.query("ROLLBACK");throw e}finally{c.release()}
}
export async function evaluate(quotes:Quote[],observedAt:number){
 if(!pool||Date.now()-observedAt>15000||observedAt>Date.now()+1000||!quotes.length)return 0;
 const c=await pool.connect();try{
 await c.query("BEGIN");
 const result=await c.query(`WITH prices AS (
 SELECT symbol, "lastPrice"::numeric AS last_price,"markPrice"::numeric AS mark_price FROM jsonb_to_recordset($1::jsonb) AS x(symbol text,"lastPrice" text,"markPrice" text)
 ), matched AS (
 UPDATE ss_alerts a SET fired_at=now(),fired_price=CASE WHEN a.kind='MARK_PRICE' THEN p.mark_price ELSE p.last_price END
 FROM prices p WHERE a.symbol=p.symbol AND a.fired_at IS NULL
 AND ((a.condition='ABOVE' AND CASE WHEN a.kind='MARK_PRICE' THEN p.mark_price ELSE p.last_price END>=a.target)
 OR (a.condition='BELOW' AND CASE WHEN a.kind='MARK_PRICE' THEN p.mark_price ELSE p.last_price END<=a.target))
 RETURNING a.id,a.account_id,a.revision,a.fired_price
 ), events AS (
 INSERT INTO ss_events(id,alert_id,revision,price) SELECT gen_random_uuid(),id,revision,fired_price FROM matched ON CONFLICT(alert_id,revision) DO NOTHING RETURNING id,alert_id
 ), deliveries AS (
 INSERT INTO ss_outbox(event_id,device_id) SELECT e.id,d.id FROM events e JOIN matched m ON m.id=e.alert_id JOIN ss_devices d ON d.account_id=m.account_id AND d.revoked_at IS NULL ON CONFLICT DO NOTHING
 ) SELECT count(*)::int AS count FROM events`,[JSON.stringify(quotes)]);
 await c.query("COMMIT");return Number(result.rows[0].count);
 }catch(e){await c.query("ROLLBACK");throw e}finally{c.release()}
}
// Transaction rolled back: tests database writes without persisting synthetic users or alerts.
export async function databaseProbe(){
 if(!pool)return false;const c=await pool.connect();try{
 await c.query("BEGIN");await c.query("INSERT INTO ss_accounts(id) VALUES($1)",[randomUUID()]);await c.query("ROLLBACK");return true;
 }catch(e){await c.query("ROLLBACK");throw e}finally{c.release()}
}
