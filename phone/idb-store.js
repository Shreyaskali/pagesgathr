// PagesGathr phone inbox storage (IndexedDB) + deterministic reminder engine.
// Loaded by both the page (app.js) and the service worker (importScripts),
// so foreground checks and periodic-sync checks share one ruleset.
// No server, no AI: notifications are computed from your own captured tabs.
(function (global) {
  'use strict';
  var DB_NAME = 'pagesgathr-pwa-db';
  var dbPromise = null;

  function pgDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB unavailable')); return; }
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function (e) {
        var db = e.target.result;
        if (!db.objectStoreNames.contains('items')) db.createObjectStore('items', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      };
      req.onsuccess = function (e) { resolve(e.target.result); };
      req.onerror = function (e) { reject(e.target.error); };
    });
    return dbPromise;
  }

  function pgAll(store) {
    return pgDb().then(function (db) { return new Promise(function (resolve, reject) {
      var tx = db.transaction(store, 'readonly');
      var req = tx.objectStore(store).getAll();
      req.onsuccess = function () { resolve(req.result || []); };
      req.onerror = function () { reject(req.error); };
    }); });
  }
  function pgPut(store, value) {
    return pgDb().then(function (db) { return new Promise(function (resolve, reject) {
      var tx = db.transaction(store, 'readwrite');
      var req = tx.objectStore(store).put(value);
      req.onsuccess = function () { resolve(value); };
      req.onerror = function () { reject(req.error); };
    }); });
  }
  function pgDelete(store, key) {
    return pgDb().then(function (db) { return new Promise(function (resolve, reject) {
      var tx = db.transaction(store, 'readwrite');
      var req = tx.objectStore(store).delete(key);
      req.onsuccess = function () { resolve(true); };
      req.onerror = function () { reject(req.error); };
    }); });
  }
  function pgClear(store) {
    return pgDb().then(function (db) { return new Promise(function (resolve, reject) {
      var tx = db.transaction(store, 'readwrite');
      var req = tx.objectStore(store).clear();
      req.onsuccess = function () { resolve(true); };
      req.onerror = function () { reject(req.error); };
    }); });
  }

  function pgLoadItems() {
    return pgAll('items').then(function (items) {
      return (items || []).filter(function (i) { return i && i.id; })
        .sort(function (a, b) { return (b.addedAt || 0) - (a.addedAt || 0); });
    });
  }
  function pgPutItem(item) { return pgPut('items', item).then(function () { return item; }); }
  function pgDeleteItem(id) { return pgDelete('items', id); }
  function pgClearItems() { return pgClear('items'); }

  function pgGetMeta(key, fallback) {
    return pgDb().then(function (db) { return new Promise(function (resolve) {
      try {
        var tx = db.transaction('meta', 'readonly');
        var req = tx.objectStore('meta').get(key);
        req.onsuccess = function () { resolve(req.result && 'value' in req.result ? req.result.value : fallback); };
        req.onerror = function () { resolve(fallback); };
      } catch (e) { resolve(fallback); }
    }); });
  }
  function pgSetMeta(key, value) { return pgPut('meta', { key: key, value: value }); }

  var DEFAULT_SETTINGS = { briefTime: '08:00', dueAlerts: true, brief: true, stale: true };

  // Returns notifications to display and records what was already sent,
  // so the same reminder never fires twice (foreground or background).
  function pgEvaluateReminders(nowMs) {
    var now = nowMs || Date.now();
    return Promise.all([pgLoadItems(), pgGetMeta('settings', {}), pgGetMeta('notified', {})])
      .then(function (results) {
        var items = results[0];
        var settings = Object.assign({}, DEFAULT_SETTINGS, results[1] || {});
        var notified = results[2] || {};
        notified.ids = notified.ids || {};
        notified.lastBriefDay = notified.lastBriefDay || '';
        notified.lastStaleAt = notified.lastStaleAt || 0;
        var notes = [];
        function fmtWhen(ts) {
          return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
        }
        if (settings.dueAlerts) {
          items.forEach(function (item) {
            if (!item.dueAt || notified.ids[item.id]) return;
            var until = item.dueAt - now;
            if (until <= 48 * 3600 * 1000) {
              var title = until < 0 ? 'Deadline passed' : until < 3600 * 1000 ? 'Due within an hour' : 'Due soon';
              notes.push({ tag: 'due-' + item.id, title: title, body: item.title + ' — ' + fmtWhen(item.dueAt), url: item.url });
              notified.ids[item.id] = now;
            }
          });
        }
        if (settings.brief) {
          var parts = String(settings.briefTime || '08:00').split(':');
          var start = new Date();
          start.setHours(parseInt(parts[0], 10) || 8, parseInt(parts[1], 10) || 0, 0, 0);
          var dayKey = start.toDateString();
          if (now >= start.getTime() && notified.lastBriefDay !== dayKey && items.length) {
            var dueSoon = items.filter(function (i) { return i.dueAt && i.dueAt - now <= 48 * 3600 * 1000; }).length;
            var p1 = items.filter(function (i) { return i.priority === 'P1'; }).length;
            notes.push({
              tag: 'morning-' + dayKey,
              title: 'Good morning — ' + items.length + ' tab' + (items.length === 1 ? '' : 's') + ' gathered',
              body: p1 + ' priority · ' + dueSoon + ' due soon. Open PagesGathr to unfold your queue.',
              url: './index.html#inbox'
            });
            notified.lastBriefDay = dayKey;
          }
        }
        if (settings.stale && now - notified.lastStaleAt > 7 * 864e5) {
          var stale = items.filter(function (i) { return now - (i.lastSeen || i.addedAt || 0) > 30 * 864e5; });
          if (stale.length) {
            notes.push({
              tag: 'stale-rescue',
              title: 'Lost & found',
              body: stale.length + ' tab' + (stale.length === 1 ? '' : 's') + ' unseen for 30+ days are waiting in Rescue.',
              url: './index.html#inbox'
            });
            notified.lastStaleAt = now;
          }
        }
        if (notes.length) {
          return pgSetMeta('notified', notified).then(function () { return notes; });
        }
        return notes;
      });
  }

  global.pgLoadItems = pgLoadItems;
  global.pgPutItem = pgPutItem;
  global.pgDeleteItem = pgDeleteItem;
  global.pgClearItems = pgClearItems;
  global.pgGetMeta = pgGetMeta;
  global.pgSetMeta = pgSetMeta;
  global.pgEvaluateReminders = pgEvaluateReminders;
  global.PG_REMINDER_DEFAULTS = DEFAULT_SETTINGS;
})(typeof self !== 'undefined' ? self : this);
