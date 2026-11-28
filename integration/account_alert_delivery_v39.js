const pushOptOut39='safesize:push:opt-out:v1';
let pushAutoNext39=0,pushAutoFailures39=0,pushAutoRunning39=false,pushVerifiedScope39='';
function pushButtons(){
  control('ss-push-enable').disabled=pushBusy||!pushInfo?.nonce||!pushSupported();
  control('ss-push-test').disabled=pushBusy||!pushInfo?.active;
  control('ss-push-disable').disabled=pushBusy||!pushInfo?.active;
  control('ss-push-check').disabled=pushBusy;
}
function applyPushInfo(data){
  pushInfo={...pushInfo,...data};
  pushEnabled=!!data.active;save('safesize:push:enabled',pushEnabled);
  const hits=new Set(alertAccount38?[]:(data.hits||[]));let changed=false;
  for(const a of savedAlerts)if(hits.has(a.id)&&!a.hit){a.hit=true;changed=true;}
  if(changed){keep();showAlerts();}
  const age=Date.now()-Date.parse(data.health?.at||'');
  const healthy=Number.isFinite(age)&&age>=-120000&&age<180000&&data.health?.crypto!==false&&['idle','ok','delivery_retry'].includes(data.health?.status);
  pushText((pushEnabled?'دستگاه ثبت شده است. ':'دستگاه ثبت نشده. ')+(healthy?'زمان‌بند سرور فعال است؛ آخرین بررسی '+new Date(data.health.at).toLocaleString('fa-IR'):(data.health?.status==='market_error'?'داده بازار سرور در دسترس نیست.':'فعال بودن زمان‌بند هنوز تأیید نشده.'))+(data.health?.status==='delivery_retry'?' ارسال برخی اعلان‌ها نیازمند تلاش مجدد است.':''));
}
async function ensurePush39(prompt=false){
 if(!pushSupported()){pushText('Web Push در این مرورگر پشتیبانی نمی‌شود.');return false;}
 if(pushBusy||(!prompt&&(document.hidden||!navigator.onLine||!alertAccount38||read(pushOptOut39,false)||Notification.permission!=='granted'||Date.now()<pushAutoNext39)))return false;
 pushBusy=true;pushAutoRunning39=true;pushButtons();pushAutoNext39=Date.now()+60000;
 try{
  if(prompt){const permission=await Notification.requestPermission();if(permission!=='granted')throw Error('مجوز اعلان داده نشد.');save(pushOptOut39,false);}
  pushText('در حال ثبت و بررسی سرویس اعلان این دستگاه…');
  const data=await pushRequest();applyPushInfo(data);
  const reg=await pushRegistration();const sub=await pushSubscription34(reg,pushInfo.publicKey);
  // Refresh the endpoint on each new session / scope or missing device registration.
  if(!data.active||pushVerifiedScope39!==alertAccount38){
   applyPushInfo(await pushRequest('subscribe',{subscription:sub.toJSON(),alerts:[]}));
  }
  if(!pushInfo?.active)throw Error('ثبت دستگاه در سرور تأیید نشد.');
  pushVerifiedScope39=alertAccount38||'';pushAutoFailures39=0;pushAutoNext39=Date.now()+60000;
  return true;
 }catch(e){pushAutoFailures39=Math.min(5,pushAutoFailures39+1);pushAutoNext39=Date.now()+Math.min(300000,15000*2**pushAutoFailures39);pushText(e.status===401?'برای ثبت اعلان وارد حساب شوید.':'ثبت اعلان کامل نشد؛ دوباره تلاش می‌شود: '+e.message);control('ss-push-login').hidden=e.status!==401;return false;}
 finally{pushAutoRunning39=false;pushBusy=false;pushButtons();}
}
async function inspectPush(){
  if(pushBusy)return;
  if(!pushSupported()){pushText('Web Push در این مرورگر پشتیبانی نمی‌شود.');return;}
  pushBusy=true;pushButtons();control('ss-push-login').hidden=true;
  try{applyPushInfo(await pushRequest());}
  catch(e){pushInfo=null;pushText(e.message);control('ss-push-login').hidden=e.status!==401;}
  finally{pushBusy=false;pushButtons();if(pushEnabled)queuePushSync();if(!pushInfo?.active&&Notification.permission==='granted'&&alertAccount38&&!read(pushOptOut39,false))ensurePush39();}
}
function queuePushSync(){scheduleAccountAlerts38();}
function pushKey(s){const b=atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4));return Uint8Array.from(b,c=>c.charCodeAt(0));}
function pushDeadline34(task,ms,msg){let timer;return Promise.race([task,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(msg)),ms)})]).finally(()=>clearTimeout(timer));}
let workerTask34=null,subscribeTask34=null;
async function pushRegistration(){
  const u=new URL(location.pathname,location.origin);u.search='sw=1';
  if(!workerTask34){workerTask34=navigator.serviceWorker.register(u.href,{scope:'/safesize/',updateViaCache:'none'}).finally(()=>{workerTask34=null;});}
  const reg=await pushDeadline34(workerTask34,15000,'ثبت سرویس اعلان طول کشید؛ اتصال مرورگر را بررسی و دوباره تلاش کنید.');
  if(reg.active)return reg;
  const ready=await pushDeadline34(navigator.serviceWorker.ready,15000,'Service Worker آماده نشد.');
  if(!ready.scope.endsWith('/safesize/'))throw Error('محدوده اعلان معتبر نیست.');
  return ready;
}
async function pushSubscription34(reg,publicKey){
  const existing=await pushDeadline34(reg.pushManager.getSubscription(),10000,'خواندن اشتراک اعلان ناموفق بود.');
  if(existing)return existing;
  if(!subscribeTask34)subscribeTask34=reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:pushKey(publicKey)}).finally(()=>{subscribeTask34=null;});
  return pushDeadline34(subscribeTask34,20000,'سرویس Push مرورگر در دسترس نیست؛ مجوز و اتصال را بررسی کنید.');
}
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
const soundPending39=new Map();let soundBusy39=false;
function visibleAlert39(rows){
 const items=Array.isArray(rows)?rows:[];let panel=control('ss-live-alert39');
 if(!panel){panel=document.createElement('aside');panel.id='ss-live-alert39';panel.setAttribute('role','alert');panel.style.cssText='position:fixed;z-index:2147483000;top:56px;right:12px;left:auto;width:min(340px,calc(100vw - 24px));box-sizing:border-box;direction:rtl;padding:13px;border:1px solid #d97706;background:#20242f;color:#fff;border-radius:10px;box-shadow:0 8px 24px #0006;white-space:normal;font:inherit';document.body.append(panel);}
 panel.replaceChildren();
 const title=document.createElement('strong');title.textContent='SafeSize | هشدار قیمت';panel.append(title);
 const msg=document.createElement('p');msg.style.margin='8px 0';msg.textContent=items.length?items.slice(0,5).map(a=>a.symbol+' · '+Number(a.fired_price||a.price).toLocaleString('en-US',{maximumFractionDigits:8})+' USDT').join(' / '):'هشدار قیمت دریافت شد.';panel.append(msg);
 const close=document.createElement('button');close.type='button';close.textContent='بستن';close.onclick=()=>panel.remove();panel.append(close);
}
async function drainSound39(){
 if(soundBusy39||document.hidden||!soundPending39.size)return;
 // Audio autoplay can be blocked until a trusted interaction. Do not mark unheard events as played.
 if(!alertTone38||alertTone38.state!=='running')return;
 soundBusy39=true;
 const batch=[...soundPending39.keys()];
 try{if(await playTone38()){const prior=alertRead38(alertHeard38,{}),now=Date.now();for(const id of batch){prior[id]=now;soundPending39.delete(id);}for(const [id,t] of Object.entries(prior))if(now-t>86400000)delete prior[id];try{alertSave38(alertHeard38,prior);}catch(_){}}}
 finally{soundBusy39=false;}
}
function hear38(events,tag,rows=[]){
 if(document.hidden)return;
 const ids=Array.isArray(events)&&events.length?events:tag?[tag]:[];if(!ids.length)return;
 const prior=alertRead38(alertHeard38,{}),fresh=ids.filter(id=>typeof id==='string'&&!prior[id]&&!soundPending39.has(id));if(!fresh.length)return;
 for(const id of fresh)soundPending39.set(id,Date.now());
 // Every new foreground price event is visible, regardless of system notification or audio permissions.
 if(tag!=='ss-test'&&!String(tag||'').startsWith('ss-test-'))visibleAlert39(rows);
 drainSound39();
 if(!alertTone38||alertTone38.state!=='running')alertState38('هشدار دریافت شد؛ برای صدای داخل برنامه یک بار صفحه را لمس کنید.');
}
function applyAccountAlerts38(data,local,oldBase){
 const changed=alertStamp38(local)!==alertStamp38(data.alerts);
 const beforeScope=oldBase?.scope||alertInitialScope38;
 if(changed)alertSave38(alertBackup38,{scope:beforeScope||data.accountScope,at:Date.now(),rows:local});
 const recent=(!oldBase||oldBase.scope===data.accountScope)?data.alerts.filter(a=>a.event&&a.fired_at&&Date.now()-a.fired_at*1000>=-10000&&Date.now()-a.fired_at*1000<120000):[];
 alertApplying38=true;
 try{
  if(changed){savedAlerts.splice(0,savedAlerts.length,...data.alerts.map(a=>({...a})));keep();showAlerts();}
  alertSave38(alertBase38,{scope:data.accountScope,revision:data.revision,rows:data.alerts});
 }finally{alertApplying38=false;}
 alertAccount38=data.accountScope;alertGuest38=false;
 alertState38('هشدارهای حساب همگام است · '+data.alerts.filter(x=>!x.hit).length+' هشدار فعال');
 // Registered devices also receive Web Push. The same event IDs prevent duplicate in-page sounds.
 if(recent.length)hear38(recent.map(a=>a.event),null,recent);
 if(NotificationSupported()&&Notification.permission==='granted'&&!read(pushOptOut39,false)&&!pushBusy&&(pushVerifiedScope39!==data.accountScope||!pushEnabled)&&Date.now()>=pushAutoNext39)ensurePush39();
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
 for(const evt of ['pointerdown','keydown'])window.addEventListener(evt,()=>{unlockTone38();if(alertTone38)alertTone38.resume().then(drainSound39).catch(()=>{});if(pushSupported()&&Notification.permission==='granted'&&alertAccount38&&!read(pushOptOut39,false)&&!pushEnabled)ensurePush39();},{passive:true,capture:true});
 if('serviceWorker' in navigator){navigator.serviceWorker.addEventListener('message',e=>{if(e.data?.type==='ss-alert-sound')hear38(e.data.events,e.data.tag);});navigator.serviceWorker.getRegistration('/safesize/').then(r=>r?.update()).catch(()=>{});}
 const btn=control('ss-alert-tone-test');if(btn)btn.onclick=async()=>{unlockTone38();const ok=await playTone38();alertState38(ok?'تست صدای داخل برنامه اجرا شد؛ شنیدن صدا را بررسی کنید.':'مرورگر اجازه پخش صدا نداد؛ تنظیمات صدا را بررسی کنید.');};
}

function configurePush(){
  startAccountAlerts38();
  control('ss-push-check').onclick=inspectPush;
  control('ss-push-enable').onclick=()=>ensurePush39(true);
  control('ss-push-test').onclick=async()=>{
    if(pushBusy||!pushInfo?.active)return;pushBusy=true;pushButtons();
    try{const data=await pushRequest('test');applyPushInfo(data);pushText(data.accepted?'سرویس Push پیام آزمایشی را پذیرفت؛ دریافت روی دستگاه را بررسی کنید.':'ارسال آزمایشی تأیید نشد.');}
    catch(e){pushText(e.message);}
    finally{pushBusy=false;pushButtons();}
  };
  control('ss-push-disable').onclick=async()=>{
    if(pushBusy||!pushInfo?.active)return;pushBusy=true;pushButtons();
    try{
      applyPushInfo(await pushRequest('unsubscribe'));save(pushOptOut39,true);pushVerifiedScope39='';
      const reg=await navigator.serviceWorker.getRegistration('/safesize/');
      const sub=await reg?.pushManager.getSubscription();if(sub)await sub.unsubscribe();
      pushSignature='';pushDirty=false;pushText('اعلان پس‌زمینه این دستگاه خاموش شد.');
    }catch(e){pushText(e.message);}
    finally{pushBusy=false;pushButtons();}
  };
  const wakePush39=()=>{if(!document.hidden&&alertAccount38&&pushSupported()){if(Notification.permission==='granted'&&!read(pushOptOut39,false))ensurePush39();else inspectPush();}};
  setTimeout(wakePush39,3000);setInterval(wakePush39,60000);
  document.addEventListener('visibilitychange',wakePush39);window.addEventListener('online',wakePush39);
}