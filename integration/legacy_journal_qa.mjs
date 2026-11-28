import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto as crypto} from 'node:crypto';

const source=fs.readFileSync(new URL('./legacy_journal_web.js',import.meta.url),'utf8');
const helper=`
function base64Decode34(a){return Uint8Array.from(atob(a),c=>c.charCodeAt(0));}
async function key34(pass,salt){if(!crypto?.subtle||pass.length<12)throw Error('Invalid passphrase');const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(pass),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}
let dialog26=()=>{throw Error('Unexpected DOM access');};
`;
const context=vm.createContext({crypto,TextEncoder,TextDecoder,Uint8Array,atob,console});
vm.runInContext(helper+'\n'+source+'\nglobalThis.decrypt=legacyDecrypt36;',context);
const decrypt=context.decrypt;
const fixture=JSON.parse(fs.readFileSync(process.argv[2]||'app/build/legacy-journal-qa.json','utf8'));
const secret='QA-only-عبارت-2026';
const result=await decrypt(fixture,secret);
assert.equal(result.source,'native-room');
assert.equal(result.exportedAt,1700000200000);
assert.equal(result.rows.length,2);
assert.equal(result.rows[0].id,17);
assert.equal(result.rows[0].symbol,'BTCUSDT');
assert.equal(result.rows[0].pnl,-7.125);
assert.equal(result.rows[0].psychologicalReason,'یادداشت آزمایشی');
assert.equal(result.rows[0].signalSource,'آزمایش');
assert.equal(result.rows[0].executedSteps,2);
assert.equal(result.rows[0].canceledSteps,1);
assert.equal(result.rows[1].isClosed,false);
assert.equal(result.rows[1].pnl,null);
assert.equal(result.rows[1].closedTimestamp,null);
assert.equal(result.rows[1].isLong,false);
assert.equal(result.rows[1].strategy,null);
await assert.rejects(()=>decrypt(fixture,'wrong-password-2026'));
let tampered=Buffer.from(fixture.cipher,'base64');tampered[0]^=1;
await assert.rejects(()=>decrypt({...fixture,cipher:tampered.toString('base64')},secret));
await assert.rejects(()=>decrypt({...fixture,iterations:1},secret));
await assert.rejects(()=>decrypt({...fixture,format:'another-format'},secret));
await assert.rejects(()=>decrypt({...fixture,salt:'AA=='},secret));
console.log('PASS: native Kotlin encrypted archive opened by WebCrypto; Persian fields, open and closed rows preserved; incorrect passwords and altered envelopes rejected');
