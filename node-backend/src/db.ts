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
// The caller owns the transaction. Scope is used only by the rollback-only preview probe.
async function evaluateWithin(c:pg.PoolClient,quotes:Quote[],accountScope:string|null=null){
 const result=await c.query(`WITH prices AS (
 SELECT symbol, "lastPrice"::numeric AS last_price,"markPrice"::numeric AS mark_price FROM jsonb_to_recordset($1::jsonb) AS x(symbol text,"lastPrice" text,"markPrice" text)
 ), matched AS (
 UPDATE ss_alerts a SET fired_at=now(),fired_price=CASE WHEN a.kind='MARK_PRICE' THEN p.mark_price ELSE p.last_price END
 FROM prices p WHERE a.symbol=p.symbol AND a.fired_at IS NULL AND ($2::uuid IS NULL OR a.account_id=$2::uuid)
 AND ((a.condition='ABOVE' AND CASE WHEN a.kind='MARK_PRICE' THEN p.mark_price ELSE p.last_price END>=a.target)
 OR (a.condition='BELOW' AND CASE WHEN a.kind='MARK_PRICE' THEN p.mark_price ELSE p.last_price END<=a.target))
 RETURNING a.id,a.account_id,a.revision,a.fired_price
 ), events AS (
 INSERT INTO ss_events(id,alert_id,revision,price) SELECT gen_random_uuid(),id,revision,fired_price FROM matched ON CONFLICT(alert_id,revision) DO NOTHING RETURNING id,alert_id
 ), deliveries AS (
 INSERT INTO ss_outbox(event_id,device_id) SELECT e.id,d.id FROM events e JOIN matched m ON m.id=e.alert_id JOIN ss_devices d ON d.account_id=m.account_id AND d.revoked_at IS NULL ON CONFLICT DO NOTHING
 ) SELECT count(*)::int AS count FROM events`,[JSON.stringify(quotes),accountScope]);
 return Number(result.rows[0].count);
}
export async function evaluate(quotes:Quote[],observedAt:number){
 if(!pool||Date.now()-observedAt>15000||observedAt>Date.now()+1000||!quotes.length)return 0;
 const c=await pool.connect();try{
 await c.query("BEGIN");
 const count=await evaluateWithin(c,quotes);
 await c.query("COMMIT");return count;
 }catch(e){await c.query("ROLLBACK");throw e}finally{c.release()}
}
// Real database integration test, isolated and always rolled back.
// No real accounts, devices, push tokens or delivery attempts are created.
export async function databaseProbe(){
 if(!pool)return false;
 const c=await pool.connect();
 const account=randomUUID(),other=randomUUID(),alert=randomUUID(),notHit=randomUUID(),otherAlert=randomUUID();
 const web=randomUUID(),android=randomUUID(),revoked=randomUUID(),foreign=randomUUID();
 const symbol="QA"+randomUUID().replace(/-/g,"").slice(0,16).toUpperCase()+"USDT";
 const expect=(ok:boolean,stage:string)=>{if(!ok)throw Error("database probe failed: "+stage)};
 try{
 await c.query("BEGIN");
 await c.query("INSERT INTO ss_accounts(id) VALUES($1),($2)",[account,other]);
 await c.query("INSERT INTO ss_alerts(id,account_id,symbol,kind,condition,target) VALUES($1,$2,$3,'MARK_PRICE','ABOVE',100),($4,$2,$3,'LAST_PRICE','ABOVE',101),($5,$6,$3,'MARK_PRICE','ABOVE',100)",[alert,account,symbol,notHit,otherAlert,other]);
 await c.query("INSERT INTO ss_devices(id,account_id,platform,revoked_at) VALUES($1,$2,'web',NULL),($3,$2,'android',NULL),($4,$2,'android',now()),($5,$6,'web',NULL)",[web,account,android,revoked,foreign,other]);
 const before=await evaluateWithin(c,[{symbol,lastPrice:"99.9",markPrice:"99.999999999999999999999999"}],account);
 expect(before===0,"below target");
 const first=await evaluateWithin(c,[{symbol,lastPrice:"99.9",markPrice:"100"}],account);
 const second=await evaluateWithin(c,[{symbol,lastPrice:"99.9",markPrice:"100"}],account);
 expect(first===1&&second===0,"threshold and idempotency");
 const alerts=await c.query("SELECT id,fired_at IS NOT NULL AS fired FROM ss_alerts WHERE id=ANY($1::uuid[])",[[alert,notHit,otherAlert]]);
 expect(alerts.rows.length===3&&alerts.rows.every(r=>r.fired===(r.id===alert)),"price kind and account scope");
 const events=await c.query("SELECT id FROM ss_events WHERE alert_id=$1",[alert]);
 expect(events.rows.length===1,"one history event");
 const delivery=await c.query("SELECT device_id FROM ss_outbox WHERE event_id=$1",[events.rows[0].id]);
 expect(delivery.rows.length===2&&delivery.rows.every(r=>r.device_id===web||r.device_id===android),"only active account devices");
 await c.query("ROLLBACK");
 const remaining=await c.query("SELECT count(*)::int AS n FROM ss_accounts WHERE id=ANY($1::uuid[])",[[account,other]]);
 expect(remaining.rows[0].n===0,"rollback cleanup");
 console.info("SAFE_SIZE_DB_PROBE passed: threshold, mark price, one event, two devices, revoked/foreign excluded, rollback");
 return true;
 }catch(e){await c.query("ROLLBACK");throw e}finally{c.release()}
}
