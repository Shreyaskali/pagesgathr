// PagesGathr phone app — BRIK-designed, LangChain-coloured, fully on-device.
// Uses the shared engine (categorizer.js) and store (idb-store.js) verbatim.
(function () {
  'use strict';

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }

  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  /* ---------- Navigation ---------- */
  function setPage(page) {
    document.querySelectorAll('.page').forEach(section => section.classList.toggle('on', section.dataset.page === page));
    document.querySelectorAll('.tab').forEach(tab => tab.classList.toggle('on', tab.dataset.page === page));
    const screen = $('screen');
    if (screen) screen.scrollTop = 0;
  }
  document.querySelectorAll('.tab').forEach(tab => { tab.onclick = () => setPage(tab.dataset.page); });

  /* ---------- Helpers ---------- */
  function effectiveDue(item) {
    if (item.dueAt) return item.dueAt;
    if (typeof parseDueDate === 'function') return parseDueDate(`${item.title || ''} ${item.url || ''}`, item.addedAt || Date.now());
    return null;
  }
  function countdown(ts) {
    const diff = ts - Date.now();
    if (diff <= 0) return { label: 'OVERDUE', cls: 'over' };
    const h = Math.floor(diff / 3600000);
    if (h < 1) return { label: `${Math.max(1, Math.floor(diff / 60000))}M LEFT`, cls: 'one' };
    if (h < 48) return { label: `${h}H ${Math.floor((diff % 3600000) / 60000)}M LEFT`, cls: 'one' };
    return { label: `${Math.floor(h / 24)}D ${h % 24}H LEFT`, cls: 'far' };
  }
  function dayParts(ts) {
    const d = new Date(ts);
    return { day: d.getDate(), mon: d.toLocaleDateString(undefined, { month: 'short' }) };
  }
  function calendarUrl(item, due) {
    const stamp = ts => new Date(ts).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const start = stamp(due), end = stamp(due + 30 * 60000);
    return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(item.title)}&dates=${start}/${end}&details=${encodeURIComponent(item.url)}`;
  }

  /* ---------- Data ---------- */
  async function loadItems() {
    try { return await window.pgLoadItems(); } catch { return []; }
  }
  async function addItem(url, title) {
    const clean = String(url || '').trim();
    if (!/^https?:\/\//i.test(clean)) return false;
    const items = await loadItems();
    const norm = typeof normalizeUrl === 'function' ? normalizeUrl(clean) : clean;
    if (items.some(i => (typeof normalizeUrl === 'function' ? normalizeUrl(i.url) : i.url) === norm)) return true;
    const cleanTitle = String(title || '').trim() || clean;
    const c = typeof classifyWithOverrides === 'function'
      ? classifyWithOverrides(clean, cleanTitle, {}) : { bucket: 'Read', priority: 'P2' };
    const due = typeof parseDueDate === 'function' ? parseDueDate(cleanTitle + ' ' + clean, Date.now()) : null;
    await window.pgPutItem({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      url: clean, title: cleanTitle, bucket: c.bucket, priority: c.priority,
      dueAt: due || undefined, device: 'Phone', status: 'inbox', starred: false,
      addedAt: Date.now(), lastSeen: Date.now()
    });
    return true;
  }

  let lastRemoved = null, toastTimer = 0;
  function showToast(text, undo) {
    const toast = $('toast');
    $('toastText').textContent = text;
    const undoBtn = $('toastUndo');
    undoBtn.style.display = undo ? '' : 'none';
    undoBtn.onclick = async () => { if (undo) await undo(); };
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 6000);
  }
  async function removeItem(id) {
    const items = await loadItems();
    lastRemoved = items.find(i => i.id === id) || null;
    try { await window.pgDeleteItem(id); } catch {}
    await renderAll();
    if (lastRemoved) showToast('Put away — undo?', async () => {
      try { await window.pgPutItem(lastRemoved); } catch {}
      lastRemoved = null; await renderAll(); $('toast').hidden = true;
    });
  }

  /* ---------- Rendering ---------- */
  async function renderToday(items) {
    const now = Date.now();
    const hour = new Date().getHours();
    const greetWord = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    let name = '';
    try { name = (await pgGetMeta('deviceName', '')) || ''; } catch {}
    const firstName = name.trim().split(/\s+/)[0];
    if ($('greeting')) $('greeting').textContent = `${greetWord}${firstName ? `, ${firstName}.` : '.'}`;
    if ($('heroCount')) $('heroCount').textContent = String(items.length);
    if ($('levelPill')) $('levelPill').textContent = `${items.length} GATHERED`;
    if ($('todayDate')) $('todayDate').textContent = new Date().toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    if ($('heroEmpty')) $('heroEmpty').style.display = items.length ? 'none' : '';

    const triaged = items.filter(i => i.status === 'done' || i.starred).length;
    const pct = items.length ? Math.round(triaged / items.length * 100) : null;
    if ($('progressPct')) $('progressPct').textContent = pct === null ? '—' : `${pct}%`;
    if ($('progressSub')) $('progressSub').textContent = items.length
      ? `${triaged} of ${items.length} pages starred or put away.`
      : 'Share a page to begin.';
    if ($('progressSeg')) {
      const filled = pct === null ? 0 : Math.round(pct / 100 * 24);
      $('progressSeg').innerHTML = Array.from({ length: 24 }, (_, i) => `<span class="seg${i < filled ? ' on' : ''}"></span>`).join('');
    }
    renderWeek(items);

    const dated = items.map(i => ({ item: i, due: effectiveDue(i) })).filter(x => x.due).sort((a, b) => a.due - b.due);
    const soon = dated.filter(x => x.due - now <= 48 * 3600000);
    const next = dated[0];
    const pill = $('duePill'), title = $('challengeTitle'), sub = $('challengeSub'), start = $('challengeStart');
    if (next) {
      const c = countdown(next.due);
      if (pill) { pill.textContent = c.label; pill.className = `timepill ${c.cls}`; }
      if (title) title.textContent = next.item.title || next.item.url;
      if (sub) sub.textContent = `${next.item.bucket} · ${new Date(next.due).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`;
      if (start) { start.style.display = ''; start.onclick = () => window.open(next.item.url, '_blank', 'noopener'); }
    } else {
      if (pill) { pill.textContent = 'NO DEADLINES'; pill.className = 'timepill far'; }
      if (title) title.textContent = 'Nothing due soon';
      if (sub) sub.textContent = 'Titles with dates become quiet reminders.';
      if (start) start.style.display = 'none';
    }

    const todayKey = new Date().toDateString();
    const gatheredToday = items.filter(i => new Date(i.addedAt || 0).toDateString() === todayKey).length;
    const p1 = items.filter(i => i.priority === 'P1').length;
    if ($('statA')) $('statA').textContent = String(gatheredToday);
    if ($('statB')) $('statB').textContent = String(p1);
    const stale = items.filter(i => now - (i.lastSeen || i.addedAt || 0) > 30 * 864e5).length;
    if ($('noticeTitle')) $('noticeTitle').textContent = stale ? 'Lost & found' : 'Quiet by design';
    if ($('noticeSub')) $('noticeSub').textContent = stale
      ? `${stale} page${stale === 1 ? '' : 's'} unseen for 30+ days — tap Queue to put them away.`
      : `${soon.length} due soon · ${p1} priority. PagesGathr only nudges when one of your pages needs you.`;
    if ($('notebadge')) $('notebadge').textContent = stale ? '!' : '✓';
  }

  function renderCalendar(items) {
    const list = $('calendarList');
    if (!list) return;
    const dated = items.map(i => ({ item: i, due: effectiveDue(i) })).filter(x => x.due).sort((a, b) => a.due - b.due).slice(0, 12);
    list.innerHTML = dated.map(({ item, due }) => {
      const d = dayParts(due);
      return `<div class="trow"><span class="tday">${d.day}<small>${esc(d.mon)}</small></span><a class="tbody" href="${esc(item.url)}" target="_blank" rel="noopener">${esc(item.title || item.url)}<small>${esc(item.bucket)} · ${esc(countdown(due).label)}</small></a><button class="tact" type="button" data-cal="${esc(item.id)}">ADD ↗</button></div>`;
    }).join('');
    if ($('calendarEmpty')) $('calendarEmpty').style.display = dated.length ? 'none' : '';
    list.querySelectorAll('[data-cal]').forEach(btn => {
      btn.onclick = () => {
        const found = items.find(i => i.id === btn.dataset.cal);
        if (found) window.open(calendarUrl(found, effectiveDue(found)), '_blank', 'noopener');
      };
    });
  }

  function renderQueue(items) {
    const list = $('queueList');
    if (!list) return;
    const rank = p => p === 'P1' ? 0 : p === 'P2' ? 1 : 2;
    const sorted = items.slice().sort((a, b) => rank(a.priority) - rank(b.priority) || (b.addedAt || 0) - (a.addedAt || 0));
    if ($('queuePill')) $('queuePill').textContent = `${items.length} PAGE${items.length === 1 ? '' : 'S'}`;
    list.innerHTML = sorted.map(item => {
      const due = effectiveDue(item);
      const dueChip = due ? `<span class="minipill due">${esc(countdown(due).label)}</span>` : '';
      let reason = 'Rules from the page title and URL.';
      if (typeof explainTab === 'function') {
        try { const e = explainTab(item.url, item.title); reason = `${e.reason} (${e.rule}).`; } catch {}
      }
      const starLabel = item.starred ? '★ STARRED' : '☆ STAR';
      return `<div class="row"><div class="rowhead"><a href="${esc(item.url)}" target="_blank" rel="noopener">${esc(item.title || item.url)}</a></div><div class="rowmeta"><span class="minipill">${esc(item.bucket)}</span><span class="minipill">${esc(item.priority)}</span>${dueChip}</div><div class="rowactions"><button class="btn primary" data-open="${esc(item.id)}">OPEN ↗</button><button class="btn${item.starred ? ' on' : ''}" data-star="${esc(item.id)}" aria-pressed="${!!item.starred}">${starLabel}</button><button class="btn" data-copy="${esc(item.id)}">COPY LINK</button><button class="btn" data-del="${esc(item.id)}">PUT AWAY</button></div><button class="whyline" data-why="${esc(item.id)}" aria-expanded="false">WHY THIS BUCKET?</button><div class="why" id="why-${esc(item.id)}" hidden>${esc(reason)}</div></div>`;
    }).join('');
    if ($('queueEmpty')) $('queueEmpty').style.display = items.length ? 'none' : '';
    list.querySelectorAll('[data-open]').forEach(b => b.onclick = () => {
      const it = items.find(i => i.id === b.dataset.open);
      if (it) window.open(it.url, '_blank', 'noopener');
    });
    list.querySelectorAll('[data-star]').forEach(b => b.onclick = async () => {
      const it = items.find(i => i.id === b.dataset.star);
      if (!it) return;
      it.starred = !it.starred;
      try { await window.pgPutItem(it); } catch {}
      await renderAll();
      showToast(it.starred ? 'Starred — keep it close.' : 'Star removed.');
    });
    list.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => {
      const it = items.find(i => i.id === b.dataset.copy);
      if (!it) return;
      try { await navigator.clipboard.writeText(it.url); showToast('Link copied — paste it on your laptop.'); }
      catch { showToast('Copy failed — long-press the title to copy.'); }
    });
    list.querySelectorAll('[data-why]').forEach(b => b.onclick = () => {
      const detail = $(`why-${b.dataset.why}`);
      if (!detail) return;
      const opening = detail.hasAttribute('hidden');
      if (opening) detail.removeAttribute('hidden'); else detail.setAttribute('hidden', '');
      b.setAttribute('aria-expanded', String(opening));
      b.textContent = opening ? 'HIDE WHY' : 'WHY THIS BUCKET?';
    });
    list.querySelectorAll('[data-del]').forEach(b => b.onclick = () => removeItem(b.dataset.del));
  }

  function renderWeek(items) {
    const host = $('weekBars');
    if (!host) return;
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const now = new Date();
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7)).getTime();
    const counts = days.map((_, idx) => {
      const start = monday + idx * 864e5;
      return items.filter(i => i.addedAt >= start && i.addedAt < start + 864e5).length;
    });
    const max = Math.max(1, ...counts);
    host.innerHTML = days.map((label, idx) => {
      const h = Math.max(4, Math.round(counts[idx] / max * 62));
      const isToday = idx === ((now.getDay() + 6) % 7);
      return `<div class="wbar"><i class="${counts[idx] ? 'on' : ''}" style="height:${h}px"></i><span>${isToday ? label[0] : label}</span></div>`;
    }).join('');
    const total = counts.reduce((a, b) => a + b, 0);
    if ($('weekSub')) $('weekSub').textContent = total ? `${total} gathered this week` : 'Pages saved, day by day';
  }

  async function renderAll() {
    const items = await loadItems();
    await renderToday(items);
    renderCalendar(items);
    renderQueue(items);
  }

  /* ---------- Capture ---------- */
  const addForm = $('addForm');
  if (addForm) {
    addForm.addEventListener('submit', async e => {
      e.preventDefault();
      const url = $('addUrl')?.value || '';
      if (await addItem(url, '')) {
        addForm.reset();
        await renderAll();
        showToast('Gathered, bucketed, and dated locally.');
        checkReminders().catch(() => {});
      } else showToast('Paste a full http(s) link.');
    });
  }

  // Share target: GET share sends ?url= and/or ?text= to this page.
  (async () => {
    const params = new URLSearchParams(location.search);
    const match = (params.get('text') || '').match(/https?:\/\/[^\s<>"']+/);
    const url = params.get('url') || (match ? match[0] : '');
    if (url) {
      const ok = await addItem(url, params.get('title') || '');
      history.replaceState(null, '', location.pathname);
      await renderAll();
      setPage('queue');
      showToast(ok ? 'Shared page gathered on this phone.' : 'That link could not be read.');
      checkReminders().catch(() => {});
    }
  })();

  /* ---------- Notifications & settings ---------- */
  async function notify(note) {
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.ready;
        await reg.showNotification(note.title, { body: note.body, tag: note.tag, silent: true, icon: 'icon-192.png' });
      }
    } catch {}
  }
  async function checkReminders() {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (typeof pgEvaluateReminders !== 'function') return;
    try {
      const notes = await pgEvaluateReminders(Date.now());
      for (const note of notes) await notify(note);
    } catch {}
  }
  function refreshNotifBtn() {
    const btn = $('notifBtn');
    if (!btn || !('Notification' in window)) return;
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const hint = $('iosHint');
    if (hint) hint.style.display = isIOS ? '' : 'none';
    btn.textContent = Notification.permission === 'granted' ? 'NOTIFICATIONS ON ✓'
      : Notification.permission === 'denied' ? 'BLOCKED IN BROWSER SETTINGS' : 'ENABLE NOTIFICATIONS';
    btn.disabled = Notification.permission === 'granted' || Notification.permission === 'denied';
  }
  if ($('notifBtn')) {
    $('notifBtn').onclick = async () => { try { await Notification.requestPermission(); } catch {} refreshNotifBtn(); checkReminders(); };
  }
  async function initSettings() {
    const defaults = { briefTime: '08:00', dueAlerts: true, brief: true, stale: true };
    let settings = defaults;
    try { settings = Object.assign(defaults, await pgGetMeta('settings', {})); } catch {}
    if ($('briefTime')) $('briefTime').value = settings.briefTime || '08:00';
    if ($('optDue')) $('optDue').checked = !!settings.dueAlerts;
    if ($('optBrief')) $('optBrief').checked = !!settings.brief;
    if ($('optStale')) $('optStale').checked = !!settings.stale;
    let name = '';
    try { name = (await pgGetMeta('deviceName', '')) || ''; } catch {}
    if ($('phoneName')) $('phoneName').value = name;
    if ($('phoneNameLabel')) $('phoneNameLabel').textContent = name || 'This phone';
    refreshNotifBtn();
  }
  async function saveSettings() {
    const value = {
      briefTime: $('briefTime')?.value || '08:00',
      dueAlerts: $('optDue')?.checked !== false,
      brief: $('optBrief')?.checked !== false,
      stale: $('optStale')?.checked !== false
    };
    try { await pgSetMeta('settings', value); } catch {}
    checkReminders().catch(() => {});
  }
  ['briefTime', 'optDue', 'optBrief', 'optStale'].forEach(id => {
    const el = $(id);
    if (el) el.addEventListener('change', () => saveSettings().catch(() => {}));
  });
  if ($('phoneName')) {
    $('phoneName').addEventListener('change', async () => {
      const val = $('phoneName').value.trim();
      if ($('phoneNameLabel')) $('phoneNameLabel').textContent = val || 'This phone';
      try { await pgSetMeta('deviceName', val); } catch {}
    });
  }
  if ($('checkBtn')) $('checkBtn').onclick = async () => {
    await checkReminders();
    showToast('Checked locally — nothing was fetched.');
  };
  if ($('clearBtn')) $('clearBtn').onclick = async () => {
    if (!confirm('Clear this phone inbox? Export a packet first if you need these pages.')) return;
    try { await pgClearItems(); } catch {}
    await renderAll();
    showToast('Phone inbox cleared.');
  };
  if ($('exportBtn')) $('exportBtn').onclick = async () => {
    const items = await loadItems();
    if (!items.length) { showToast('Add a page first.'); return; }
    const packet = { source: 'pagesgathr-phone-app', exportedAt: new Date().toISOString(), items };
    const blob = new Blob([JSON.stringify(packet, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `pagesgathr-phone-packet-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    showToast('Packet saved — Import ↑ in the laptop extension.');
  };

  let deferred = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; });
  window.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkReminders().catch(() => {}); });
  setInterval(() => checkReminders().catch(() => {}), 60000);

  window.__pgPhone = { addItem, renderAll, checkReminders, setPage };
  const greetEl = $('greeting');
  if (greetEl) greetEl.textContent = 'Gathering…';
  renderAll().catch(() => {});
  initSettings().catch(() => {});
  checkReminders().catch(() => {});
})();
