 // Legacy native journal: a read-only, encrypted file handoff. No upload, account write, or Paper Trading conversion.
 const legacyFormat36='SafeSize-Legacy-Journal-v1';
 async function legacyDecrypt36(envelope,secret){
  if(!envelope||envelope.format!==legacyFormat36||envelope.v!==1||envelope.alg!=='AES-256-GCM/PBKDF2-SHA256'||envelope.iterations!==600000||secret.length<12||secret.length>256)throw Error('قالب فایل یا عبارت عبور معتبر نیست');
  for(const k of ['salt','iv','cipher'])if(typeof envelope[k]!=='string'||envelope[k].length>2000100||!/^[A-Za-z0-9+/]+={0,2}$/.test(envelope[k]))throw Error('فایل رمزنگاری‌شده معتبر نیست');
  const salt=base64Decode34(envelope.salt),iv=base64Decode34(envelope.iv),cipher=base64Decode34(envelope.cipher);
  if(salt.length!==16||iv.length!==12||cipher.length<16||cipher.length>1500016)throw Error('حجم یا قالب فایل معتبر نیست');
  const key=await key34(secret,salt);let plain;
  try{plain=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(legacyFormat36)},key,cipher);}catch(_){throw Error('عبارت عبور اشتباه است یا فایل آسیب دیده است');}
  let data;try{data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain));}finally{new Uint8Array(plain).fill(0);}
  if(!data||data.v!==1||data.source!=='native-room'||!Number.isSafeInteger(data.exportedAt)||!Array.isArray(data.rows)||data.rows.length>10000)throw Error('ساختار ژورنال معتبر نیست');
  const ids=new Set(),intKeys=['id','riskPercent','entrySteps','executedSteps','canceledSteps','leverage','timestamp'],numKeys=['totalPositionSize','lockedMargin'],strKeys=['psychologicalReason','strategy','signalSource'];
  for(const x of data.rows){if(!x||!intKeys.every(k=>Number.isSafeInteger(x[k]))||x.id<=0||ids.has(x.id)||typeof x.symbol!=='string'||typeof x.isLong!=='boolean'||typeof x.isClosed!=='boolean'||!numKeys.every(k=>Number.isFinite(x[k]))||!(x.pnl===null||Number.isFinite(x.pnl))||!(x.closedTimestamp===null||Number.isSafeInteger(x.closedTimestamp))||!strKeys.every(k=>x[k]===null||typeof x[k]==='string'))throw Error('یکی از رکوردهای ژورنال معتبر نیست');ids.add(x.id);}
  return data;
 }
 function legacyJournal36(){
  const d=dialog26('آرشیو ژورنال اندروید','فایل رمزنگاری‌شده را از ژورنال برنامه اندروید بگیرید. اطلاعات فقط در حافظه همین پنجره باز می‌شود؛ به سرور ارسال یا با معاملات آزمایشی ترکیب نمی‌شود.');
  const file=field26(d,'انتخاب فایل ژورنال',el26('input'));file.type='file';file.accept='.json,application/json';
  const pass=field26(d,'عبارت عبور',el26('input'));pass.type='password';pass.autocomplete='off';
  const status=txt26(d,'هنوز فایلی باز نشده است'),search=field26(d,'جستجوی نماد',el26('input'));search.type='search';search.dir='ltr';
  const rows=el26('div'),pager=el26('div');let archive=null,page=0,busy=false,closed=false;
  const fmt=n=>Number.isFinite(n)?new Intl.NumberFormat('en-US',{maximumFractionDigits:8}).format(n):'ثبت نشده';
  const date=n=>Number.isSafeInteger(n)&&Math.abs(n)<=8640000000000000?new Date(n).toLocaleString('fa-IR'):'ثبت نشده';
  function render(){rows.replaceChildren();pager.replaceChildren();if(!archive)return;const q=search.value.trim().toLowerCase(),all=archive.rows.filter(x=>x.symbol.toLowerCase().includes(q));const pages=Math.max(1,Math.ceil(all.length/20));page=Math.min(page,pages-1);status.textContent='کل '+archive.rows.length+' معامله · '+archive.rows.filter(x=>!x.isClosed).length+' باز · '+archive.rows.filter(x=>x.isClosed).length+' بسته · خروجی '+date(archive.exportedAt)+' · '+all.length+' نتیجه';
   for(const x of all.slice(page*20,page*20+20)){const card=el26('details');card.style.cssText='border:1px solid var(--border);border-radius:8px;padding:10px;margin:8px 0;overflow-wrap:anywhere';const title=el26('summary');title.textContent=x.symbol+' · '+(x.isLong?'LONG':'SHORT')+' · '+(x.isClosed?'بسته':'باز');card.append(title);for(const [k,v] of [['شناسه',x.id],['حجم دلاری',fmt(x.totalPositionSize)],['مارجین',fmt(x.lockedMargin)],['اهرم',x.leverage],['ریسک درصد',x.riskPercent],['پله‌ها (کل / اجرا / لغو)',[x.entrySteps,x.executedSteps,x.canceledSteps].join(' / ')],['سود و زیان',fmt(x.pnl)],['زمان ورود',date(x.timestamp)],['زمان بسته شدن',date(x.closedTimestamp)],['استراتژی',x.strategy??'ثبت نشده'],['منبع سیگنال',x.signalSource??'ثبت نشده'],['دلیل روان‌شناختی',x.psychologicalReason??'ثبت نشده']]){const p=el26('p');p.style.margin='5px 0';p.textContent=k+': '+v;card.append(p);}rows.append(card);}
   const prev=b('قبلی',()=>{page--;render();}),next=b('بعدی',()=>{page++;render();}),info=el26('span');prev.disabled=page===0;next.disabled=page>=pages-1;info.textContent=' '+(page+1)+' / '+pages+' ';pager.append(prev,info,next);}
  search.oninput=()=>{page=0;render();};
  d.addEventListener('close',()=>{closed=true;archive=null;pass.value='';file.value='';search.value='';rows.replaceChildren();pager.replaceChildren();},{once:true});
  const unlock=b('باز کردن آرشیو',async()=>{if(busy||closed)return;const f=file.files?.[0],secret=pass.value;pass.value='';if(!f||f.size>2000500){status.textContent='فایل را انتخاب کنید؛ حجم مجاز حداکثر حدود ۲ مگابایت است';return;}busy=true;unlock.disabled=true;status.textContent='در حال رمزگشایی محلی…';try{const data=await legacyDecrypt36(JSON.parse(await f.text()),secret);if(closed)return;archive=data;page=0;render();}catch(e){if(!closed)status.textContent=e instanceof SyntaxError?'فایل JSON معتبر نیست':e.message;}finally{busy=false;unlock.disabled=false;}});
  d.append(unlock,pager,rows);d.showModal();
 }
 const dialog34=dialog26;dialog26=function(title,note){const d=dialog34(title,note);if(title==='ابزارهای تحلیل'){d.append(b('انتقال جلسه Replay',()=>{d.close();transferReplay34();}),b('سینک رمزنگاری‌شده ژورنال',()=>{d.close();paperVault34();}),b('آرشیو ژورنال اندروید',()=>{d.close();legacyJournal36();}));}return d;};