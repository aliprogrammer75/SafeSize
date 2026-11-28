const auto33Key='safesize:autosync:config:v1',base33Key='safesize:autosync:base:v1',backup33Key='safesize:autosync:backup:v1';
 let auto33Busy=false,auto33Next=0,auto33Fails=0,auto33Pending=null,auto33Text='در حال بررسی حساب…',auto33Touched=false,auto33First=true,auto37Guest=false,auto37Seen=null,auto37DirtyAt=0,auto37LastPointer=0,auto37Pointer=new Set(),auto37LastRequest=0,auto37Paused=false;
 const auto33Get=(k,f)=>{try{return JSON.parse(localStorage.getItem(k))??f;}catch(_){return f;}};
 const auto33Set=(k,v)=>{localStorage.setItem(k,JSON.stringify(v));};
 function stable33(v){if(v===undefined)return 'undefined';if(v===null||typeof v!=='object')return JSON.stringify(v);if(Array.isArray(v))return '['+v.map(stable33).join(',')+']';return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable33(v[k])).join(',')+'}';}
 const equal33=(a,b)=>stable33(a)===stable33(b);
 function sanitize33(s){const entries={};for(const [k,v] of Object.entries(s?.entries||{}))if(syncAllowed(k)&&k!=='safesize:viewport:auto:v1')entries[k]=v;const p=s?.preferences||{};return {entries,preferences:{axis:['normal','log','percentage'].includes(p.axis)?p.axis:'normal',zone:['Etc/UTC','Asia/Tehran','browser'].includes(p.zone)?p.zone:'Etc/UTC',favorites:Array.isArray(p.favorites)?[...new Set(p.favorites.slice(0,1000).filter(v=>typeof v==='string'&&/^[A-Z0-9]{2,20}USDT$/.test(v)))]:[]}};}
 // Automatic account-first sync; merge individual drawing IDs, not whole symbol lists.
 const draw37=k=>/^(draw:v2:|safesize:second:draw:|safesize:extra:draw:)/.test(k);
 function mergeRows37(base,local,remote,conflicts,key){
  const valid=x=>x===undefined||(Array.isArray(x)&&x.every(v=>v&&typeof v.id==='string')&&new Set(x.map(v=>v.id)).size===x.length);
  if(!valid(base)||!valid(local)||!valid(remote))return null;
  const m=x=>new Map((x||[]).map(v=>[v.id,v])),a=m(base),l=m(local),r=m(remote),out=[];
  for(const id of new Set([...r.keys(),...l.keys(),...a.keys()])){
   const av=a.get(id),lv=l.get(id),rv=r.get(id);let v;
   if(equal33(lv,rv))v=lv;
   else if(base!==undefined&&equal33(lv,av))v=rv;
   else if(base!==undefined&&equal33(rv,av))v=lv;
   else if(base===undefined&&lv===undefined)v=rv;
   else if(base===undefined&&rv===undefined)v=lv;
   else{conflicts.push({kind:'drawing',key,id});v=rv;}
   if(v!==undefined)out.push(v);
  }
  return {value:out.length||local!==undefined||remote!==undefined?out:undefined};
 }
 function merge33(base,local,remote){
  const result={entries:{},preferences:{}},conflicts=[];
  for(const kind of ['entries','preferences']){
   const a=base?.[kind]||{},l=local[kind]||{},r=remote[kind]||{};
   for(const key of new Set([...Object.keys(a),...Object.keys(l),...Object.keys(r)])){
    const av=a[key],lv=l[key],rv=r[key];let v;
    if(equal33(lv,rv))v=lv;
    else if(base&&equal33(lv,av))v=rv;
    else if(base&&equal33(rv,av))v=lv;
    else if(kind==='entries'&&draw37(key)){
     const merged=mergeRows37(av,lv,rv,conflicts,key);
     if(merged)v=merged.value;else{conflicts.push({kind,key});v=rv;}
    }else if(!base&&lv===undefined)v=rv;
    else if(!base&&rv===undefined)v=lv;
    else{conflicts.push({kind,key});v=rv;}
    if(v!==undefined)result[kind][key]=v;
   }
  }
  return {snapshot:sanitize33(result),conflicts};
 }
 function show33(msg){
  auto33Text=msg;const e=control('ss-auto33-state');if(e)e.textContent=msg;
  const chip=control('ss-auto33-chip');if(chip){chip.textContent=auto37Guest?'ورود / سینک':auto37Paused?'سینک · مکث':auto33Pending?'سینک · در انتظار':'سینک';chip.title=msg;}
 }
 async function request33(body,nonce){const res=await fetch(workspaceUrl(),{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(12000),...(body?{method:'POST',headers:{'Content-Type':'application/json','X-SafeSize-Nonce':nonce},body:JSON.stringify(body)}:{})});let data;try{data=await res.json();}catch(_){const e=Error('پاسخ سرور معتبر نیست');e.status=res.status;throw e;}if(!res.ok){const e=Error(data.message||'خطای همگام‌سازی');e.status=res.status;throw e;}if(typeof data.accountScope!=='string'||!data.accountScope)throw Error('شناسه حساب معتبر نیست');return data;}
 function safeApply33(){return initialized&&!replay&&!historical&&!switching&&!placement&&!gesture&&!drag30&&!direct30&&!collect15&&!brush&&!tenPending.size&&!auto37Pointer.size&&!document.querySelector('dialog[open]')&&Date.now()-auto37LastPointer>900;}
 function backup37(local,remote,scope,conflicts=[]){const old=auto33Get(backup33Key,null);if(old&&!old.scope)auto33Set('safesize:autosync:backup:legacy',old);const item={local,remote,scope,at:Date.now(),conflicts};auto33Set(backup33Key,item);if(conflicts.length)auto33Set('safesize:autosync:conflict:v2',item);}
 function apply33(next,local,remote,scope,rev,conflicts=[]){
  if(!safeApply33())throw Error('در انتظار پایان ویرایش');
  const changed=[...new Set([...Object.keys(local.entries),...Object.keys(next.entries)])].filter(k=>!equal33(local.entries[k],next.entries[k]));
  const drawingsOnly=equal33(local.preferences,next.preferences)&&changed.every(draw37);
  backup37(local,remote,scope,conflicts);
  const keys=new Set([...changed,settingsKey,base33Key]),raw=new Map([...keys].map(k=>[k,localStorage.getItem(k)]));
  try{
   for(const k of changed){if(!syncAllowed(k))continue;if(next.entries[k]===undefined)localStorage.removeItem(k);else localStorage.setItem(k,JSON.stringify(next.entries[k]));}
   const settings=auto33Get(settingsKey,{});for(const k of ['axis','zone','favorites'])settings[k]=next.preferences[k];auto33Set(settingsKey,settings);
   auto33Set(base33Key,{scope,revision:rev,snapshot:next});
  }catch(e){for(const k of keys){const v=raw.get(k);if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v);}throw Error('ذخیره محلی کامل نشد؛ تنظیمات قبلی بازیابی شد');}
  auto37Seen=stable33(next);auto37DirtyAt=0;auto33Pending=null;auto33Fails=0;
  if(drawingsOnly){
   try{
    if(changed.includes(drawingKey)){selection(null);restoreDrawings(market.symbol,market.type);historyButtons();redrawLayer();}
    for(const i of [1,2,3]){const slot=slotInfo(i);if(slot?.loaded&&changed.includes(slot.key)&&!tenRestore(slot,next.entries[slot.key]||[]))throw Error('بازیابی ترسیم ناموفق');}
    syncShared26();show33('همگام با حساب · '+new Date().toLocaleTimeString('fa-IR'));return;
   }catch(_){/* A full refresh is the safe fallback if live rendering fails. */}
  }
  location.reload();
 }
 async function runSync33({manual=false}={}){
  const conf=auto33Get(auto33Key,{});if(auto33Busy||!initialized||document.hidden||!navigator.onLine||auto37Paused||(!manual&&Date.now()<auto33Next))return;
  if(!safeApply33())return;
  auto33Busy=true;auto37LastRequest=Date.now();auto33Next=Date.now()+8000;
  try{
   const server=await request33();auto37Guest=false;
   const stored=auto33Get(base33Key,null),previousScope=conf.scope||stored?.scope;
   const changedAccount=!!previousScope&&previousScope!==server.accountScope;
   const base=!changedAccount&&stored?.scope===server.accountScope&&stored.snapshot?sanitize33(stored.snapshot):null;
   const local=sanitize33(collectWorkspace()),remote=server.snapshot?sanitize33(server.snapshot):null;
   const merged=changedAccount?{snapshot:remote||sanitize33({}),conflicts:[{kind:'account-change'}]}:remote?merge33(base,local,remote):{snapshot:local,conflicts:[]};
   const next=merged.snapshot,needsApply=!equal33(local,next),needsWrite=!changedAccount&&(!remote||!equal33(remote,next));
   // Never transfer a previous account's local workspace into a different account.
   if((needsApply||needsWrite)&&(!safeApply33()||!equal33(local,sanitize33(collectWorkspace())))){auto33Pending={};auto33Next=Date.now()+1000;show33('پس از پایان ویرایش خودکار همگام می‌شود');return;}
   if(needsWrite){
    if(remote&&merged.conflicts.length)backup37(local,remote,server.accountScope,merged.conflicts);
    const outgoing={...next,entries:{...next.entries}},legacyView=server.snapshot?.entries?.['safesize:viewport:auto:v1'];if(legacyView!==undefined)outgoing.entries['safesize:viewport:auto:v1']=legacyView;
    const saved=await request33({revision:server.revision,snapshot:outgoing},server.nonce);
    if(saved.accountScope!==server.accountScope||!equal33(sanitize33(saved.snapshot),next))throw Error('پاسخ ذخیره‌سازی معتبر نیست');server.revision=saved.revision;
   }
   if(needsApply&&(!safeApply33()||!equal33(local,sanitize33(collectWorkspace())))){auto33Pending={};auto33Next=Date.now()+1000;show33('تغییر جدید محلی؛ بررسی دوباره');return;}
   // Persist the new scope only after the old workspace was safely applied.
   if(needsApply){apply33(next,local,remote,server.accountScope,server.revision,merged.conflicts);auto33Set(auto33Key,{enabled:true,scope:server.accountScope});return;}
   auto33Set(base33Key,{scope:server.accountScope,revision:server.revision,snapshot:next});auto33Set(auto33Key,{enabled:true,scope:server.accountScope});
   auto37Seen=stable33(next);auto37DirtyAt=0;auto33Pending=null;auto33Fails=0;show33('همگام با حساب · '+new Date().toLocaleTimeString('fa-IR'));
  }catch(e){
   auto33Fails=Math.min(4,auto33Fails+1);
   if(e.status===401){auto37Guest=true;auto33Next=Date.now()+60000;show33('برای همگام‌سازی وارد حساب شوید');}
   else if(e.status===409){auto33Next=Date.now()+1500;show33('نسخه حساب تغییر کرد؛ ادغام خودکار');}
   else{auto33Next=Date.now()+Math.min(120000,8000*2**auto33Fails);show33('همگام‌سازی موقتاً قطع است؛ تلاش خودکار مجدد: '+e.message);}
  }finally{auto33Busy=false;}
 }
 function sync33(opts={}){if(navigator.locks?.request)return navigator.locks.request('safesize-workspace-v1',{ifAvailable:true},lock=>lock?runSync33(opts):undefined);return runSync33(opts);}
 function autoDialog33(){
  const d=dialog26('همگام‌سازی خودکار حساب','با ورود به حساب، ترسیم‌ها و تنظیمات به‌صورت خودکار منتقل می‌شوند. سرمایه، کلیدهای صرافی و ژورنال محلی ارسال نمی‌شوند. هنگام ویرایش یا Replay اعمال تغییرات تا پایان کار به تعویق می‌افتد.');
  const status=txt26(d,auto33Text);status.id='ss-auto33-state';
  const login=el26('a');login.href='/wp-login.php?redirect_to=%2Fsafesize%2F';login.textContent='ورود به حساب / تغییر حساب';d.append(login);
  d.append(b('بررسی اکنون',()=>{d.close();auto33Next=0;auto37Paused=false;}),b(auto37Paused?'ادامه همگام‌سازی':'مکث موقت در این تب',()=>{auto37Paused=!auto37Paused;auto33Next=0;d.close();show33(auto37Paused?'همگام‌سازی در این تب متوقف است':'در حال بررسی حساب…');}),b('دریافت پشتیبان قبل از ادغام',()=>{const data=auto33Get('safesize:autosync:conflict:v2',null)||auto33Get(backup33Key,null);if(!data){say('پشتیبان موجود نیست');return;}downloadWorkspaceBackup(data);}));
  d.showModal();
 }
 window.addEventListener('pointerdown',e=>{auto37Pointer.add(e.pointerId);auto37LastPointer=Date.now();},{capture:true,passive:true});
 for(const e of ['pointerup','pointercancel'])window.addEventListener(e,v=>{auto37Pointer.delete(v.pointerId);auto37LastPointer=Date.now();},{capture:true,passive:true});
 window.addEventListener('blur',()=>auto37Pointer.clear());window.addEventListener('keydown',()=>{auto37LastPointer=Date.now();},{capture:true,passive:true});
 const ready33=ChartNative.ready;ChartNative.ready=async function(){
  await ready33.call(this);const h=control('ss-tv-zone')?.parentElement;
  if(h&&!control('ss-auto33-chip')){
   const e=b('سینک',autoDialog33);e.id='ss-auto33-chip';h.prepend(e);
   // Both old and new account controls open the same non-destructive status panel.
   const oldButton=control('ss-sync-open');if(oldButton)oldButton.onclick=autoDialog33;
   const autoTick33=()=>{
    if(document.hidden||!navigator.onLine||!initialized||auto37Paused||auto33Busy||!safeApply33())return;
    const current=stable33(sanitize33(collectWorkspace()));
    if(auto37Seen===null)auto37Seen=current;
    else if(current!==auto37Seen){auto37Seen=current;auto37DirtyAt=Date.now();}
    if(!auto37Guest&&auto37DirtyAt&&Date.now()-auto37DirtyAt>=900&&Date.now()-auto37LastRequest>=2000&&!auto33Fails)auto33Next=Math.min(auto33Next,Date.now());
    if(Date.now()>=auto33Next)sync33();
   };
   const wake=()=>{if(!document.hidden){auto33Next=0;autoTick33();}};
   setTimeout(autoTick33,1200);setInterval(autoTick33,1000);document.addEventListener('visibilitychange',wake);window.addEventListener('online',wake);window.addEventListener('focus',wake);
  }
  document.documentElement.dataset.ssThirtyThreeReady='true';
 };
 
 