// Phase 38: shared account alerts; browser audio is foreground-only.
const alertBase38='safesize:account-alerts:base:v2',alertBackup38='safesize:account-alerts:backup:v2',alertHeard38='safesize:account-alerts:heard:v2';
let alertAccount38=null,alertBusy38=false,alertNext38=0,alertDirty38=false,alertApplying38=false,alertGuest38=false,alertFailures38=0,alertTone38=null,alertTimer38=0,alertStarted38=false,alertInitialScope38='';
const alertRead38=(k,f)=>{try{return JSON.parse(localStorage.getItem(k))??f;}catch(_){return f;}};
const alertSave38=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
const alertRule38=x=>({id:x.id,symbol:x.symbol,type:x.type,condition:x.condition,price:+x.price});
const alertEq38=(a,b)=>a===undefined||b===undefined?a===b:JSON.stringify(alertRule38(a))===JSON.stringify(alertRule38(b));
function alertRows38(){
 const rows=[],ids=new Set();let changed=false;
 for(const a of savedAlerts){
  if(!a||!(/^[A-Z0-9]{2,20}USDT$/).test(a.symbol)||!['LAST_PRICE','MARK_PRICE'].includes(a.type)||!['ABOVE','BELOW'].includes(a.condition)||!Number.isFinite(+a.price)||+a.price<=0)continue;
  if(!/^[A-Za-z0-9-]{12,64}$/.test(a.id||'')||ids.has(a.id)){a.id=crypto.randomUUID();changed=true;}
  ids.add(a.id);rows.push({...alertRule38(a),hit:!!a.hit,...(typeof a.event==='string'?{event:a.event,fired_at:a.fired_at,fired_price:a.fired_price}:{})});
 }
 if(changed)keep();return rows;
}
const alertStamp38=rows=>JSON.stringify(rows.map(a=>({...alertRule38(a),hit:!!a.hit,event:a.event||null})).sort((a,b)=>a.id.localeCompare(b.id)));
function alertDelta38(base,local,remote){
 const a=new Map((base||[]).map(x=>[x.id,x])),l=new Map(local.map(x=>[x.id,x])),r=new Map(remote.map(x=>[x.id,x])),upsert=[],del=[];
 for(const id of new Set([...a.keys(),...l.keys()])){
  const av=a.get(id),lv=l.get(id),rv=r.get(id);
  if(!base){if(lv&&!lv.hit&&!rv)upsert.push(alertRule38(lv));continue;}
  if(alertEq38(av,lv))continue;
  // If another device changed the same rule, keep the server version; independent edits merge.
  if(!alertEq38(av,rv)&&!alertEq38(lv,rv))continue;
  if(lv&&!alertEq38(lv,rv))upsert.push(alertRule38(lv));
  else if(!lv&&rv)del.push(id);
 }
 return {upsert,delete:del};
}
async function alertRequest38(body,nonce){
 const u=new URL(location.pathname,location.origin);u.search='push=1&account=1';
 const r=await fetch(u,{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(15000),...(body?{method:'POST',headers:{'Content-Type':'application/json','X-SafeSize-Nonce':nonce},body:JSON.stringify({action:'account',...body})}:{})});
 let data;try{data=await r.json();}catch(_){data={};}
 if(!r.ok){const e=Error(data.message||('HTTP '+r.status));e.status=r.status;throw e;}
 if(!data.accountScope||typeof data.revision!=='string'||!Array.isArray(data.alerts))throw Error('پاسخ حساب معتبر نیست');
 return data;
}
function alertState38(msg){const e=control('ss-account-alert-state');if(e)e.textContent=msg;}
function unlockTone38(){
 try{if(!alertTone38){const C=window.AudioContext||window.webkitAudioContext;if(!C)return false;alertTone38=new C();}
 if(alertTone38.state==='suspended')alertTone38.resume().catch(()=>{});return true;}catch(_){return false;}
}
async function playTone38(){
 if(!unlockTone38())return false;
 try{await alertTone38.resume();if(alertTone38.state!=='running')return false;
 const t=alertTone38.currentTime;[880,1175,880].forEach((hz,i)=>{const o=alertTone38.createOscillator(),g=alertTone38.createGain(),start=t+i*.22;o.type='sine';o.frequency.value=hz;g.gain.setValueAtTime(.001,start);g.gain.exponentialRampToValueAtTime(.18,start+.025);g.gain.exponentialRampToValueAtTime(.001,start+.19);o.connect(g);g.connect(alertTone38.destination);o.start(start);o.stop(start+.20);});return true;}catch(_){return false;}
}
function hear38(events,tag){
 if(document.hidden)return;
 const ids=Array.isArray(events)&&events.length?events:tag?[tag]:[];if(!ids.length)return;
 const prior=alertRead38(alertHeard38,{}),now=Date.now(),fresh=ids.filter(id=>typeof id==='string'&&!prior[id]);if(!fresh.length)return;
 // Mark before playback to avoid duplicate foreground sounds across the poll and worker.
 for(const id of fresh)prior[id]=now;for(const [id,t] of Object.entries(prior))if(now-t>86400000)delete prior[id];
 try{alertSave38(alertHeard38,prior);}catch(_){}
 playTone38().then(ok=>{if(!ok)alertState38('هشدار دریافت شد؛ برای فعال شدن صدای داخل برنامه یک بار تست صدا را بزنید.');});
}
function applyAccountAlerts38(data,local,oldBase){
 const changed=alertStamp38(local)!==alertStamp38(data.alerts);
 const beforeScope=oldBase?.scope||alertInitialScope38;
 if(changed)alertSave38(alertBackup38,{scope:beforeScope||data.accountScope,at:Date.now(),rows:local});
 const recent=oldBase?.scope===data.accountScope?data.alerts.filter(a=>a.event&&a.fired_at&&Date.now()-a.fired_at*1000<120000&&!oldBase.rows.some(b=>b.event===a.event)): [];
 alertApplying38=true;
 try{
  if(changed){savedAlerts.splice(0,savedAlerts.length,...data.alerts.map(a=>({...a})));keep();showAlerts();}
  alertSave38(alertBase38,{scope:data.accountScope,revision:data.revision,rows:data.alerts});
 }finally{alertApplying38=false;}
 alertAccount38=data.accountScope;alertGuest38=false;
 alertState38('هشدارهای حساب همگام است · '+data.alerts.filter(x=>!x.hit).length+' هشدار فعال');
 // Registered devices also receive Web Push. The same event IDs prevent duplicate in-page sounds.
 if(recent.length)hear38(recent.map(a=>a.event));
}
async function syncAccountAlerts38(){
 if(alertBusy38||document.hidden||!navigator.onLine||Date.now()<alertNext38)return;
 alertBusy38=true;alertNext38=Date.now()+8000;alertDirty38=false;
 try{
  let data=await alertRequest38();
  const local=alertRows38(),base=alertRead38(alertBase38,null),priorScope=base?.scope||alertInitialScope38;
  const sameAccount=!priorScope||priorScope===data.accountScope;
  const delta=sameAccount?alertDelta38(base?.scope===data.accountScope?base.rows:null,local,data.alerts):{upsert:[],delete:[]};
  if(!sameAccount)alertSave38(alertBackup38,{scope:priorScope,at:Date.now(),rows:local});
  if(delta.upsert.length||delta.delete.length)data=await alertRequest38({revision:data.revision,...delta},data.nonce);
  if(alertStamp38(alertRows38())!==alertStamp38(local)){alertDirty38=true;alertNext38=Date.now()+1000;return;}
  applyAccountAlerts38(data,local,base);alertFailures38=0;
 }catch(e){
  if(e.status===401){alertGuest38=true;alertNext38=Date.now()+60000;alertState38('برای همگام‌سازی هشدارها وارد حساب شوید.');}
  else{alertFailures38++;alertNext38=Date.now()+(e.status===409?2000:Math.min(60000,4000*2**Math.min(alertFailures38,4)));alertState38('همگام‌سازی هشدارها موقتاً قطع است؛ تلاش مجدد خودکار.');}
 }finally{alertBusy38=false;}
}
function scheduleAccountAlerts38(){
 if(alertApplying38)return;
 alertDirty38=true;
 if(!alertGuest38&&!alertFailures38){alertNext38=Math.min(alertNext38,Date.now()+1000);}
}
function startAccountAlerts38(){
 if(alertStarted38)return;alertStarted38=true;
 alertInitialScope38=alertRead38(alertBase38,null)?.scope||alertRead38('safesize:autosync:config:v1',{})?.scope||'';
 const wake=()=>{if(!document.hidden){alertNext38=0;syncAccountAlerts38();}};
 setTimeout(wake,1800);setInterval(syncAccountAlerts38,1000);
 document.addEventListener('visibilitychange',wake);window.addEventListener('online',wake);window.addEventListener('focus',wake);
 for(const evt of ['pointerdown','keydown'])window.addEventListener(evt,unlockTone38,{once:true,passive:true,capture:true});
 if('serviceWorker' in navigator){navigator.serviceWorker.addEventListener('message',e=>{if(e.data?.type==='ss-alert-sound')hear38(e.data.events,e.data.tag);});navigator.serviceWorker.getRegistration('/safesize/').then(r=>r?.update()).catch(()=>{});}
 const btn=control('ss-alert-tone-test');if(btn)btn.onclick=async()=>{unlockTone38();const ok=await playTone38();alertState38(ok?'تست صدای داخل برنامه اجرا شد؛ شنیدن صدا را بررسی کنید.':'مرورگر اجازه پخش صدا نداد؛ تنظیمات صدا را بررسی کنید.');};
}
