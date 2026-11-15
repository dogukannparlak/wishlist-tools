// WLT.store — chrome.storage.local sarmalayıcısı. Amazon DOM'una bağımlı değildir (popup'ta da çalışır).
(function () {
  'use strict';
  const WLT = (globalThis.WLT = globalThis.WLT || {});

  const KEY_SETTINGS = 'wlt_settings';
  const KEY_LOG = 'wlt_log';
  const KEY_JOB = 'wlt_job';
  const LOG_LIMIT = 5000;
  const DEFAULT_SETTINGS = { debug: false, dryRun: false, lastBackupAt: null, lastBackupFile: null };

  const area = () => globalThis.chrome.storage.local;
  const rawGet = (key) => area().get(key).then((r) => r[key]);
  const rawSet = (key, value) => area().set({ [key]: value });

  // Tüm okuma-değiştir-yaz işlemlerini sıraya sokar; bir hata kuyruğu bozmaz.
  let queue = Promise.resolve();
  function enqueue(fn) {
    const run = queue.then(fn);
    queue = run.catch(() => {});
    return run;
  }

  const settingsListeners = [];

  function applyDebug(settings) {
    if (WLT.util) WLT.util.debugEnabled = !!(settings && settings.debug);
  }

  // Ayarlar anahtar başına saklanır (`wlt_set_<ad>`): popup ve sayfa aynı anda farklı
  // ayar yazsa bile birbirini ezmez (oku-değiştir-yaz yok). Eski `wlt_settings`
  // nesnesi yalnız okunur (geçiş), üzerine anahtar başına değerler yazılır.
  const SET_PREFIX = 'wlt_set_';
  const isSettingsKey = (k) => k === KEY_SETTINGS || k.startsWith(SET_PREFIX);

  async function readSettings() {
    const all = await area().get(null);
    const out = Object.assign({}, DEFAULT_SETTINGS, all[KEY_SETTINGS] || {});
    for (const k of Object.keys(all)) if (k.startsWith(SET_PREFIX)) out[k.slice(SET_PREFIX.length)] = all[k];
    return out;
  }

  async function readLog() {
    const l = await rawGet(KEY_LOG);
    return Array.isArray(l) ? l : [];
  }

  // LOG_LIMIT aşılınca en eski batch'leri BÜTÜN olarak at (yarım batch geri almayı bozar).
  // Tek bir batch tek başına sınırı aşıyorsa son çare olarak kayıt bazında kes.
  function trimLog(log) {
    if (log.length <= LOG_LIMIT) return log;
    const order = [];
    const sizes = new Map();
    for (const e of log) {
      if (!sizes.has(e.batchId)) order.push(e.batchId);
      sizes.set(e.batchId, (sizes.get(e.batchId) || 0) + 1);
    }
    let total = log.length;
    const drop = new Set();
    for (const id of order) {
      if (total <= LOG_LIMIT || drop.size === order.length - 1) break; // en yeni batch'i asla bütün atma
      drop.add(id);
      total -= sizes.get(id);
    }
    const kept = log.filter((e) => !drop.has(e.batchId));
    return kept.length > LOG_LIMIT ? kept.slice(kept.length - LOG_LIMIT) : kept;
  }

  function groupBatches(entries) {
    const map = new Map();
    for (const e of entries) {
      let b = map.get(e.batchId);
      if (!b) {
        b = {
          batchId: e.batchId, type: e.type, undoOf: e.undoOf || null, ts: e.ts,
          source: e.source, target: e.target,
          counts: { success: 0, error: 0, skipped: 0 }, entries: [],
        };
        map.set(e.batchId, b);
      }
      if (b.counts[e.status] !== undefined) b.counts[e.status]++;
      b.entries.push(e);
    }
    return [...map.values()].reverse(); // yeniden eskiye
  }

  const store = {
    LOG_LIMIT,
    DEFAULT_SETTINGS,
    isSettingsKey,

    getSettings: () => enqueue(readSettings),

    setSettings(patch) {
      return enqueue(async () => {
        const obj = {};
        for (const [k, v] of Object.entries(patch || {})) obj[SET_PREFIX + k] = v;
        if (Object.keys(obj).length) await area().set(obj); // tek atomik yazma, yalnız değişen anahtarlar
        const next = await readSettings();
        applyDebug(next);
        return next;
      });
    },

    onSettingsChanged(cb) {
      settingsListeners.push(cb);
    },

    appendLog(entries) {
      const add = Array.isArray(entries) ? entries : [entries];
      if (!add.length) return Promise.resolve();
      return enqueue(async () => {
        await rawSet(KEY_LOG, trimLog((await readLog()).concat(add)));
      });
    },

    getLog: () => enqueue(readLog),

    clearLog: () => enqueue(() => rawSet(KEY_LOG, [])),

    async exportLog() {
      const entries = await store.getLog();
      const file = 'wishlist-log-' + WLT.util.fileStamp() + '.json';
      WLT.util.downloadJson(file, {
        schemaVersion: 1, exportedAt: WLT.util.nowIso(), entries,
      });
      return file;
    },

    async getBatches() {
      return groupBatches(await store.getLog());
    },

    // En yeni, başarılı kaydı olan ve henüz geri alınmamış taşıma batch'i.
    async getLastUndoableBatch() {
      const batches = await store.getBatches();
      const undoneSuccess = new Map(); // moveBatchId -> geri alınan (success+skipped) toplamı
      for (const b of batches) {
        if (b.type === 'undo' && b.undoOf) {
          undoneSuccess.set(b.undoOf, (undoneSuccess.get(b.undoOf) || 0) + b.counts.success + b.counts.skipped);
        }
      }
      for (const b of batches) {
        if (b.type !== 'move' || b.counts.success <= 0) continue;
        const handled = undoneSuccess.get(b.batchId) || 0;
        if (handled >= b.counts.success) continue; // tamamen geri alınmış
        return b;
      }
      return null;
    },

    getJob: () => enqueue(async () => (await rawGet(KEY_JOB)) || null),

    setJob: (job) => enqueue(() => rawSet(KEY_JOB, job)),

    updateJobItem(index, patch) {
      return enqueue(async () => {
        const job = await rawGet(KEY_JOB);
        if (!job || !Array.isArray(job.items) || !job.items[index]) return null;
        Object.assign(job.items[index], patch || {});
        await rawSet(KEY_JOB, job);
        return job;
      });
    },

    // İşin üst alanlarını günceller (ör. sekme kilidi). İş yoksa null.
    patchJob(patch) {
      return enqueue(async () => {
        const job = await rawGet(KEY_JOB);
        if (!job) return null;
        Object.assign(job, patch || {});
        await rawSet(KEY_JOB, job);
        return job;
      });
    },

    clearJob: () => enqueue(() => area().remove(KEY_JOB)),
  };

  WLT.store = store;

  // Başlangıç: debug bayrağını ayarla ve değişiklikleri izle.
  try {
    if (globalThis.chrome && chrome.storage && chrome.storage.local) {
      store.getSettings().then(applyDebug).catch(() => {});
      if (chrome.storage.onChanged) {
        chrome.storage.onChanged.addListener((changes, areaName) => {
          if (areaName !== 'local' || !Object.keys(changes).some(isSettingsKey)) return;
          readSettings().then((next) => {
            applyDebug(next);
            settingsListeners.forEach((cb) => {
              try { cb(next); } catch (_) { /* dinleyici hatası diğerlerini etkilemesin */ }
            });
          }).catch(() => {});
        });
      }
    }
  } catch (_) { /* depolama yoksa sessiz geç */ }
})();
