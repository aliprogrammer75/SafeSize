import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto as crypto} from 'node:crypto';

const source=fs.readFileSync(new URL('./legacy_journal_web.js',import.meta.url),'utf8');
const helper=`
function base64Encode34(a){let s='';for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s);}
function base64Decode34(a){return Uint8Array.from(atob(a),c=>c.charCodeAt(0));}
async function key34(pass,salt){if(!crypto?.subtle||pass.length<12)throw Error('Invalid passphrase');const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(pass),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}
let dialog26=()=>{throw Error('Unexpected DOM access');};
`;
const context=vm.createContext({crypto,TextEncoder,TextDecoder,Uint8Array,atob,btoa,console});
vm.runInContext(helper+'\n'+source+'\nglobalThis.decrypt=legacyDecrypt36;globalThis.convert=legacyFromBackup36;globalThis.seal=legacySeal36;',context);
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

const old={initialBalance:9876.54,risk:{daily:'2'},trades:[
    {id:24,symbol:'SOLUSDT',isLong:false,riskPercent:2,totalPositionSize:120,entrySteps:1,leverage:4,lockedMargin:30,timestamp:1700000300000},
    {id:25,symbol:'ETHUSDT',isLong:true,riskPercent:1,totalPositionSize:80,entrySteps:2,leverage:2,lockedMargin:40,isClosed:true,pnl:4.5,strategy:'ستاپ'}
]};
const converted=context.convert(old,1700000400000);
assert.equal(converted.rows.length,2);
assert.equal(converted.rows[0].executedSteps,1);
assert.equal(converted.rows[0].canceledSteps,0);
assert.equal(converted.rows[0].isClosed,false);
assert.equal(converted.rows[0].pnl,null);
assert.equal(converted.rows[1].timestamp,null);
assert.equal(converted.rows[1].strategy,'ستاپ');
assert.ok(!('initialBalance' in converted)&&!('risk' in converted));
const sealed=await context.seal(converted,secret);
const reopened=await decrypt(sealed,secret);
assert.equal(JSON.stringify(reopened),JSON.stringify(converted));
assert.throws(()=>context.convert({...old,trades:[old.trades[0],old.trades[0]]}));
assert.throws(()=>context.convert({...old,schema:2}));
console.log('PASS: old native JSON backup converted locally; defaults preserved, absent timestamp remains null, non-journal balance and risk fields excluded');
