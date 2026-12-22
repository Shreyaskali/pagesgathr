// PagesGathr site: live classifier demo + on-device phone companion.
// Classifier globals come from categorizer.js; storage/reminder evaluation
// from idb-store.js (shared with the service worker). Everything is local:
// no server, no AI, no subscription.
(function () {
  'use strict';

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').then(async reg => {
        try {
          if (reg.periodicSync) await reg.periodicSync.register('pagesgathr-reminders', { minInterval: 12 * 60 * 60 * 1000 });
        } catch {}
      }).catch(() => {});
    });
  }

  const yearEl = document.getElementById('year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  /* ---------- Live demo ---------- */
  const demoForm = document.getElementById('demoForm');
  const demoResult = document.getElementById('demoResult');
  const demoPill = document.getElementById('demoPill');
  const demoReason = document.getElementById('demoReason');

  function runDemo(url, title) {
    if (typeof classifyWithOverrides !== 'function') return;
    const result = classifyWithOverrides(url, title, {});
    let reason = 'Automatic bucket from title + URL.';
    try {
      const expl = explainTab(url, title);
      reason = `${expl.reason} (rule: ${expl.rule})`;
    } catch {}
    if (demoPill) demoPill.textContent = `${result.bucket} · ${result.priority}`;
    if (demoReason) {
      demoReason.textContent = `${reason} Computed locally in your browser — nothing was fetched or sent.`;
    }
    if (demoResult) demoResult.hidden = false;
  }

  if (demoForm) {
    demoForm.addEventListener('submit', event => {
      event.preventDefault();
      runDemo(document.getElementById('demoUrl')?.value || '', document.getElementById('demoTitle')?.value || '');
    });
  }
  document.querySelectorAll('.sample').forEach(btn => {
    btn.addEventListener('click', () => {
      const urlInput = document.getElementById('demoUrl');
      const titleInput = document.getElementById('demoTitle');
      if (urlInput) urlInput.value = btn.dataset.url || '';
      if (titleInput) titleInput.value = btn.dataset.title || '';
      runDemo(btn.dataset.url || '', btn.dataset.title || '');
      document.getElementById('demo')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  /* ---------- Install prompt ---------- */
  let deferredInstall = null;
  const installBtn = document.getElementById('installBtn');
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredInstall = event;
    if (installBtn) installBtn.hidden = false;
  });
  if (installBtn) {
    installBtn.addEventListener('click', async () => {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      try { await deferredInstall.userChoice; } catch {}
      deferredInstall = null;
      installBtn.hidden = true;
    });
  }

  /* ---------- Phone companion storage (IndexedDB, legacy fallback) ---------- */
  const LEGACY_KEY = 'pagesgathr.pwa.items.v1';
  const LEGACY_SETTINGS_KEY = 'pagesgathr.pwa.settings.v1';
  let migrated = false;

  function legacyLoad() {
    try {
      const raw = JSON.parse(localStorage.getItem(LEGACY_KEY) || '[]');
      return (Array.isArray(raw) ? raw : []).filter(i => i && typeof i.url === 'string')
        .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
    } catch { return []; }
  }
  function legacySave(items) {
    try { localStorage.setItem(LEGACY_KEY, JSON.stringify(items)); } catch {}
  }
  async function migrateLegacy() {
    if (migrated) return;
    migrated = true;
    try {
      const raw = localStorage.getItem(LEGACY_KEY);
      if (!raw || typeof pgLoadItems !== 'function') return;
      const arr = JSON.parse(raw);
      if (Array.isArray(arr) && arr.length) {
        const existing = await pgLoadItems();
        const seen = new Set(existing.map(i => i.id));
        for (const item of arr) if (item && item.id && !seen.has(item.id)) await pgPutItem(item);
      }
      localStorage.removeItem(LEGACY_KEY);
    } catch {}
  }
  async function loadItems() {
    try { await migrateLegacy(); return await pgLoadItems(); } catch { return legacyLoad(); }
  }
  async function persistItem(item) {
    try { await migrateLegacy(); await pgPutItem(item); }
    catch { const arr = legacyLoad(); arr.unshift(item); legacySave(arr); }
  }
  async function removeItemById(id) {
    try { await pgDeleteItem(id); } catch { legacySave(legacyLoad().filter(i => i.id !== id)); }
  }
  async function clearAllItems() {
    try { await pgClearItems(); } catch {}
    legacySave([]);
  }
  async function getSettings() {
    const defaults = Object.assign({ briefTime: '08:00', dueAlerts: true, brief: true, stale: true }, (typeof PG_REMINDER_DEFAULTS !== 'undefined' ? PG_REMINDER_DEFAULTS : {}));
    try { return Object.assign(defaults, await pgGetMeta('settings', {})); }
    catch {
      try { return Object.assign(defaults, JSON.parse(localStorage.getItem(LEGACY_SETTINGS_KEY) || '{}')); }
      catch { return defaults; }
    }
  }
  async function saveSettings(value) {
    try { await pgSetMeta('settings', value); }
    catch { try { localStorage.setItem(LEGACY_SETTINGS_KEY, JSON.stringify(value)); } catch {} }
  }

  /* ---------- Dates & calendar ---------- */
  function fmtDate(ts) {
    const d = new Date(ts);
    const day = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const hours = d.getHours();
    return hours === 9 && d.getMinutes() === 0 ? day : `${day}, ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  }
  function fmtIcs(ts) {
    return new Date(ts).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  }
  function calendarTemplateUrl(item) {
    const start = fmtIcs(item.dueAt);
    const end = fmtIcs(item.dueAt + 30 * 60000);
    return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(item.title)}&dates=${start}/${end}&details=${encodeURIComponent(item.url)}`;
  }
  function downloadIcs(item) {
    const esc = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
    const ics = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PagesGathr//Phone Companion//EN', 'BEGIN:VEVENT',
      `UID:${item.id}@pagesgathr`, `DTSTAMP:${fmtIcs(Date.now())}`, `DTSTART:${fmtIcs(item.dueAt)}`,
      `DTEND:${fmtIcs(item.dueAt + 30 * 60000)}`, `SUMMARY:${esc(item.title)}`, `URL:${item.url}`,
      'END:VEVENT', 'END:VCALENDAR'
    ].join('\r\n');
    const blob = new Blob([ics], { type: 'text/calendar' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `pagesgathr-${item.id}.ics`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ---------- Reminder engine display (evaluation lives in idb-store.js) ---------- */
  async function notifyOne(note) {
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.ready;
        await reg.showNotification(note.title, {
          body: note.body, tag: note.tag, silent: true,
          icon: 'icon-192.png', badge: 'icon-192.png', data: { url: note.url || './index.html#inbox' }
        });
        return true;
      }
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(note.title, { body: note.body, tag: note.tag, silent: true });
        return true;
      }
    } catch {}
    return false;
  }
  async function checkReminders() {
    if (!('Notification' in window) || Notification.permission !== 'granted') return { shown: 0 };
    if (typeof pgEvaluateReminders !== 'function') return { shown: 0 };
    let notes = [];
    try { notes = await pgEvaluateReminders(Date.now()); } catch { return { shown: 0 }; }
    let shown = 0;
    for (const note of notes) if (await notifyOne(note)) shown++;
    return { shown };
  }

  /* ---------- Phone inbox UI ---------- */
  const pwaList = document.getElementById('pwaList');
  const pwaCount = document.getElementById('pwaCount');
  const pwaForm = document.getElementById('pwaForm');

  function effectiveDue(item) {
    if (item.dueAt) return item.dueAt;
    if (typeof parseDueDate === 'function') return parseDueDate(`${item.title || ''} ${item.url || ''}`, item.addedAt || Date.now());
    return null;
  }

  function renderBrikCards(items) {
    const greetEl = document.getElementById('brikGreet');
    if (!greetEl) return;
    const now = Date.now();
    const hour = new Date().getHours();
    greetEl.textContent = hour < 12 ? 'Good morning.' : hour < 18 ? 'Good afternoon.' : 'Good evening.';
    const datedItems = items.map(item => ({ item, due: effectiveDue(item) })).filter(x => x.due);
    const dueSoon = datedItems.filter(x => x.due - now <= 48 * 3600 * 1000).length;
    const p1 = items.filter(i => i.priority === 'P1').length;
    const countEl = document.getElementById('qvCount');
    if (countEl) countEl.textContent = String(items.length);
    const barEl = document.getElementById('qvBar');
    if (barEl) {
      const filled = items.length ? Math.round(datedItems.length / items.length * 24) : 0;
      barEl.innerHTML = Array.from({ length: 24 }, (_, idx) => `<span class="seg${idx < filled ? ' on' : ''}"></span>`).join('');
    }
    const subEl = document.getElementById('qvSub');
    if (subEl) subEl.textContent = items.length ? `${p1} priority · ${dueSoon} due soon · ${datedItems.length} dated` : 'Share a link here and it lands in your queue — sorted, dated, ready.';
    const dueEl = document.getElementById('statDuePhone');
    if (dueEl) dueEl.textContent = String(dueSoon);
    const p1El = document.getElementById('statP1Phone');
    if (p1El) p1El.textContent = String(p1);
    const calList = document.getElementById('calList');
    const calEmpty = document.getElementById('calEmpty');
    if (calList) {
      const upcoming = datedItems.sort((a, b) => a.due - b.due).slice(0, 5);
      calList.innerHTML = upcoming.map(({ item, due }) => {
        const d = new Date(due);
        const month = d.toLocaleDateString(undefined, { month: 'short' });
        return `<li><span class="cal-day">${d.getDate()}<small>${escapeHtml(month)}</small></span><a href="${escapeHtml(item.url)}" target="_blank" rel="noopener">${escapeHtml(item.title || item.url)}</a><a class="calink" href="${escapeHtml(calendarTemplateUrl({ ...item, dueAt: due }))}" target="_blank" rel="noopener">Calendar ↗</a></li>`;
      }).join('');
      if (calEmpty) calEmpty.style.display = upcoming.length ? 'none' : '';
    }
  }

  async function renderPwaItems() {
    const items = await loadItems();
    const now = Date.now();
    const dueSoon = items.filter(i => i.dueAt && i.dueAt - now <= 48 * 3600 * 1000).length;
    if (pwaCount) {
      pwaCount.textContent = items.length
        ? `${items.length} link${items.length === 1 ? '' : 's'} captured on this phone${dueSoon ? ` · ${dueSoon} due within 48h` : ''} — export below, then Import ↑ in the laptop dashboard.`
        : 'No captured links yet on this device.';
    }
    try {
      if (navigator.setAppBadge) {
        if (dueSoon > 0) await navigator.setAppBadge(dueSoon); else await navigator.clearAppBadge();
      }
    } catch {}
    if (!pwaList) return;
    pwaList.innerHTML = items.map(item => {
      const due = item.dueAt
        ? `<span class="duechip">Due ${escapeHtml(fmtDate(item.dueAt))}</span><a class="calink" href="${escapeHtml(calendarTemplateUrl(item))}" target="_blank" rel="noopener">Calendar ↗</a><button type="button" data-ics="${escapeHtml(item.id || '')}">.ics ↓</button>`
        : '';
      return `<li><span class="pill">${escapeHtml(item.priority || '')}</span><a href="${escapeHtml(item.url)}" target="_blank" rel="noopener">${escapeHtml(item.title || item.url)}</a>${due}<span class="pill">${escapeHtml(item.bucket || '')}</span><button type="button" data-remove="${escapeHtml(item.id || '')}" aria-label="Remove">×</button></li>`;
    }).join('');
    renderBrikCards(items);
  }

  async function addPwaItem(url, title) {
    const cleanUrl = String(url || '').trim();
    let parsed;
    try { parsed = new URL(cleanUrl); } catch { return false; }
    if (!['http:', 'https:'].includes(parsed.protocol)) return false;
    const items = await loadItems();
    const norm = typeof normalizeUrl === 'function' ? normalizeUrl(cleanUrl) : cleanUrl;
    if (items.some(i => (typeof normalizeUrl === 'function' ? normalizeUrl(i.url) : i.url) === norm)) return true;
    const cleanTitle = String(title || '').trim() || cleanUrl;
    const c = typeof classifyWithOverrides === 'function'
      ? classifyWithOverrides(cleanUrl, cleanTitle, {})
      : { bucket: 'Read', priority: 'P2' };
    const dueAt = typeof parseDueDate === 'function' ? parseDueDate(`${cleanTitle} ${cleanUrl}`, Date.now()) : null;
    await persistItem({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      url: cleanUrl, title: cleanTitle, bucket: c.bucket, priority: c.priority,
      device: 'Phone PWA', status: 'inbox', starred: false,
      addedAt: Date.now(), lastSeen: Date.now(),
      ...(dueAt ? { dueAt } : {})
    });
    await renderPwaItems();
    checkReminders().catch(() => {});
    return true;
  }

  if (pwaForm) {
    pwaForm.addEventListener('submit', async event => {
      event.preventDefault();
      const ok = await addPwaItem(document.getElementById('pwaUrl')?.value || '', document.getElementById('pwaTitle')?.value || '');
      if (ok) {
        pwaForm.reset();
        document.getElementById('pwaUrl')?.focus();
      } else if (pwaCount) {
        pwaCount.textContent = 'That link could not be read — paste a full http(s) URL.';
      }
    });
  }
  if (pwaList) {
    pwaList.addEventListener('click', async event => {
      const removeBtn = event.target.closest('[data-remove]');
      if (removeBtn) {
        await removeItemById(removeBtn.dataset.remove);
        await renderPwaItems();
        return;
      }
      const icsBtn = event.target.closest('[data-ics]');
      if (icsBtn) {
        const items = await loadItems();
        const item = items.find(i => i.id === icsBtn.dataset.ics);
        if (item && item.dueAt) downloadIcs(item);
      }
    });
  }
  const pwaExport = document.getElementById('pwaExport');
  if (pwaExport) {
    pwaExport.addEventListener('click', async () => {
      const items = await loadItems();
      if (!items.length) {
        if (pwaCount) pwaCount.textContent = 'Add a link first — then export the packet for your laptop.';
        return;
      }
      const packet = { source: 'pagesgathr-pwa', exportedAt: new Date().toISOString(), items };
      const blob = new Blob([JSON.stringify(packet, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `pagesgathr-pwa-packet-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
  }
  const pwaClear = document.getElementById('pwaClear');
  if (pwaClear) {
    pwaClear.addEventListener('click', async () => {
      if (!(await loadItems()).length) return;
      if (window.confirm('Clear the phone inbox on this device? Export a packet first if you still need these links.')) {
        await clearAllItems();
        await renderPwaItems();
      }
    });
  }

  /* ---------- Reminder settings UI ---------- */
  const notifBtn = document.getElementById('notifBtn');
  const briefTimeInput = document.getElementById('briefTime');
  const optDue = document.getElementById('optDue');
  const optBrief = document.getElementById('optBrief');
  const optStale = document.getElementById('optStale');

  function refreshNotifBtn() {
    if (!notifBtn) return;
    if (!('Notification' in window)) { notifBtn.hidden = true; return; }
    if (Notification.permission === 'granted') { notifBtn.textContent = 'Notifications on ✓'; notifBtn.disabled = true; }
    else if (Notification.permission === 'denied') { notifBtn.textContent = 'Notifications blocked in browser settings'; notifBtn.disabled = true; }
    else { notifBtn.textContent = 'Enable notifications'; notifBtn.disabled = false; }
  }
  if (notifBtn) {
    notifBtn.addEventListener('click', async () => {
      try { await Notification.requestPermission(); } catch {}
      refreshNotifBtn();
      checkReminders().catch(() => {});
    });
  }
  async function initSettings() {
    const settings = await getSettings();
    if (briefTimeInput) briefTimeInput.value = settings.briefTime || '08:00';
    if (optDue) optDue.checked = !!settings.dueAlerts;
    if (optBrief) optBrief.checked = !!settings.brief;
    if (optStale) optStale.checked = !!settings.stale;
    refreshNotifBtn();
  }
  async function persistSettingsFromUi() {
    await saveSettings({
      briefTime: briefTimeInput?.value || '08:00',
      dueAlerts: optDue ? !!optDue.checked : true,
      brief: optBrief ? !!optBrief.checked : true,
      stale: optStale ? !!optStale.checked : true
    });
    checkReminders().catch(() => {});
  }
  [briefTimeInput, optDue, optBrief, optStale].forEach(el => {
    if (el) el.addEventListener('change', () => persistSettingsFromUi().catch(() => {}));
  });

  if (pwaList) {
    setInterval(() => { checkReminders().catch(() => {}); }, 60000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') checkReminders().catch(() => {});
    });
  }

  const phoneNameInput = document.getElementById('phoneName');
  const phoneNameLabel = document.getElementById('phoneNameLabel');
  async function initPhoneName() {
    let name = '';
    try { name = (await pgGetMeta('deviceName', '')) || ''; } catch {}
    if (!name) { try { name = localStorage.getItem('pagesgathr.pwa.deviceName') || ''; } catch {} }
    if (phoneNameInput) phoneNameInput.value = name;
    if (phoneNameLabel) phoneNameLabel.textContent = name || 'This phone';
  }
  if (phoneNameInput) {
    phoneNameInput.addEventListener('change', async () => {
      const val = phoneNameInput.value.trim();
      if (phoneNameLabel) phoneNameLabel.textContent = val || 'This phone';
      try { await pgSetMeta('deviceName', val); } catch {}
      try { localStorage.setItem('pagesgathr.pwa.deviceName', val); } catch {}
    });
  }
  initPhoneName().catch(() => {});

  window.__pagesgathrPwa = { addPwaItem, checkReminders, loadItems };

  renderPwaItems().catch(() => {});
  initSettings().catch(() => {});
  checkReminders().catch(() => {});
})();
