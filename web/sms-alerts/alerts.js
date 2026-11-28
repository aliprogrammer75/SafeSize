function installAccountAlerts() {
  const root = document.getElementById('ss-account-alerts');
  if (!root) return;
  const id = key => document.getElementById('ss-account-alert-' + key);
  const dialog = root.closest('dialog');
  const form = id('form');
  const field = name => form.elements.namedItem(name);
  const checks = [...form.querySelectorAll('[name=channel]')];
  const status = id('status');
  const list = id('rules');
  const busyControls = [...root.querySelectorAll('button')];
  const triggerNames = {
    TOUCH: 'رسیدن به سطح', CROSS_UP: 'عبور رو به بالا', CROSS_DOWN: 'عبور رو به پایین', TP: 'حد سود', SL: 'حد ضرر'
  };
  const outcomes = {
    queued: 'در صف', sending: 'در حال ارسال', retry: 'در انتظار تلاش مجدد', accepted: 'پذیرفته‌شده',
    delivered: 'تحویل شد', undelivered: 'تحویل نشد', delivery_unknown: 'تحویل نامشخص',
    uncertain: 'نتیجه نامشخص', rejected: 'ارسال ناموفق', cancelled: 'لغو شد', expired: 'مهلت ارسال گذشت',
    insufficient_credit: 'اعتبار ناکافی', limit: 'سقف روزانه', no_device: 'دستگاه ثبت نشده', partial: 'ارسال به بخشی از دستگاه‌ها'
  };
  let state = null;
  let busy = false;
  let edit = null;
  let refreshTimer = 0;

  function setBusy(value) {
    busy = value;
    for (const control of busyControls) control.disabled = value;
  }

  function begin(rule = null, price) {
    edit = rule || {id: crypto.randomUUID(), revision: 0};
    form.reset();
    field('symbol').value = rule?.symbol || market?.symbol || '';
    field('type').value = rule?.type || market?.type || 'LAST_PRICE';
    field('kind').value = rule?.kind || 'TOUCH';
    field('price').value = rule?.price || price || '';
    field('side').value = rule?.side || 'long';
    for (const check of checks) check.checked = (rule?.channels || ['app']).includes(check.value);
    id('side').hidden = !['TP', 'SL'].includes(field('kind').value);
    form.hidden = false;
    if (!dialog.open) dialog.showModal();
    field('price').focus();
  }

  function announceEvents() {
    if (!state.scope) return;
    const key = 'safesize:account-alert-seen:' + state.scope;
    const previous = read(key, []);
    const seen = new Set(Array.isArray(previous) ? previous : []);
    const unread = state.rules.filter(rule => rule.hitAt && rule.channels.includes('app') && !seen.has(rule.id));
    if (unread.length && !document.hidden) {
      const last = unread.at(-1);
      document.getElementById('web-status').textContent = 'هشدار فعال شد · ' + last.symbol + ' · ' + last.hitPrice + ' USDT';
      save(key, [...seen, ...unread.map(rule => rule.id)].slice(-120));
    }
  }

  function render() {
    id('body').hidden = false;
    id('login').hidden = true;
    id('phone').hidden = !state.available && !state.mobile;
    id('verify-start').hidden = !state.available;
    id('verify-code').hidden = !state.available || !state.verifyPending;
    id('remove').hidden = !state.mobile && !state.verifyPending;
    id('mobile').textContent = state.mobile
      ? 'شماره تأییدشده ' + state.mobile + ' · ظرفیت امروز ' + state.remaining + ' · پذیرفته‌شده ' + state.sent
      : 'برای فعال شدن پیامک شماره موبایل را تأیید کنید.';
    checks.find(check => check.value === 'sms').disabled = !state.available || !state.mobile;
    id('channel-note').textContent = state.mobile && state.available
      ? 'پوش به ثبت دستگاه در بخش اعلان پس‌زمینه نیاز دارد.'
      : 'پیامک پس از فعال شدن سرویس و تأیید شماره قابل انتخاب است. پوش به ثبت دستگاه نیاز دارد.';
    list.replaceChildren();
    for (const rule of state.rules) {
      const item = document.createElement('li');
      const summary = document.createElement('span');
      const symbol = document.createElement('bdi');
      symbol.textContent = rule.symbol + ' · ' + rule.price + ' USDT';
      summary.append(symbol, ' · ' + triggerNames[rule.kind] + ' · ' + (rule.type === 'MARK_PRICE' ? 'Mark' : 'Last'));
      summary.append(rule.hitAt
        ? ' · فعال شد در ' + rule.hitPrice + ' USDT'
        : rule.channels.length ? ' · در انتظار' : ' · غیرفعال');
      if (rule.sms) {
        summary.append(' · پیامک ' + (outcomes[rule.sms] || 'نامشخص'));
        if (rule.retryReason === 'insufficient_credit') summary.append('، اعتبار ناکافی');
      }
      if (rule.push) summary.append(' · پوش ' + (outcomes[rule.push] || 'نامشخص'));
      item.append(summary);
      const button = (text, action) => {
        const control = document.createElement('button');
        control.type = 'button';
        control.textContent = text;
        control.onclick = () => { if (!busy) action(); };
        item.append(control);
      };
      if (!rule.hitAt) button('ویرایش', () => begin(rule));
      button('حذف', () => run({action:'delete', id:rule.id, revision:rule.revision}, 'هشدار حذف شد.'));
      list.append(item);
    }
    announceEvents();
  }

  async function run(payload = null, message = '', quiet = false) {
    if (busy) return false;
    setBusy(true);
    const url = new URL(location.pathname, location.origin);
    url.search = 'account-alerts=1';
    try {
      const response = await fetch(url, {
        cache:'no-store', credentials:'same-origin', signal:AbortSignal.timeout(16000),
        ...(payload ? {
          method:'POST',
          headers:{'Content-Type':'application/json','X-SafeSize-Nonce':state?.nonce || ''},
          body:JSON.stringify(payload)
        } : {})
      });
      const data = await response.json();
      if (response.status === 401) {
        state = null;
        id('body').hidden = true;
        id('login').hidden = false;
      }
      if (!response.ok) throw Error(data.message || 'بررسی هشدارهای حساب انجام نشد.');
      if (edit && state?.scope && state.scope !== data.scope) {
        edit = null;
        form.hidden = true;
      }
      state = data;
      render();
      status.textContent = data.requestStatus === 'uncertain'
        ? 'وضعیت ارسال کد نامشخص است. اگر کد رسید، آن را وارد کنید.'
        : message || (data.rules.length ? '' : 'هنوز هشداری ثبت نشده است.');
      return true;
    } catch (error) {
      if (!quiet || dialog.open) status.textContent = error.name === 'TypeError' || error.name === 'TimeoutError'
        ? 'اتصال به سرور برقرار نشد. دوباره بررسی کنید.'
        : error.message;
      return false;
    } finally {
      setBusy(false);
    }
  }

  field('kind').onchange = () => { id('side').hidden = !['TP', 'SL'].includes(field('kind').value); };
  form.onsubmit = async event => {
    event.preventDefault();
    if (!edit || !state || busy) return;
    const data = new FormData(form);
    const channels = data.getAll('channel');
    if (!channels.length) { status.textContent = 'حداقل یک روش اطلاع‌رسانی انتخاب کنید.'; return; }
    const price = data.get('price').trim()
      .replace(/[۰-۹٠-٩]/g, c => String(c.charCodeAt(0) & 15)).replace('٫', '.');
    if (await run({
      action:'save', id:edit.id, revision:edit.revision, symbol:data.get('symbol').toUpperCase(),
      type:data.get('type'), kind:data.get('kind'), side:data.get('side'), price, channels
    }, 'هشدار ذخیره شد.')) form.hidden = true;
  };
  id('new').onclick = () => begin();
  id('cancel').onclick = () => { form.hidden = true; edit = null; };
  id('refresh').onclick = () => run();
  id('verify-start').onsubmit = async event => {
    event.preventDefault();
    const input = event.target.elements.namedItem('phone');
    if (await run({action:'requestCode', phone:input.value}, 'کد تأیید درخواست شد.')) {
      input.value = '';
      id('verify-code').elements.namedItem('code').focus();
    }
  };
  id('verify-code').onsubmit = async event => {
    event.preventDefault();
    const input = event.target.elements.namedItem('code');
    const code = input.value;
    input.value = '';
    await run({action:'verify', code}, 'شماره تأیید شد.');
  };
  id('remove').onclick = () => run({action:'removePhone'}, 'شماره حذف و پیامک هشدارها خاموش شد.');
  window.SafeSizeAccountAlerts = {
    open(price) {
      if (!state) return false;
      begin(null, price);
      return true;
    }
  };
  new MutationObserver(() => {
    if (dialog.open) run();
  }).observe(dialog, {attributes:true, attributeFilter:['open']});
  function schedule() {
    clearTimeout(refreshTimer);
    if (!document.hidden) {
      run(null, '', true);
      refreshTimer = setTimeout(schedule, 60000);
    }
  }
  document.addEventListener('visibilitychange', schedule);
  window.addEventListener('online', schedule);
  schedule();
}
