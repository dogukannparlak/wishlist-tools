// WLT.util — genel yardımcılar. Amazon DOM'una bağımlı değildir.
(function () {
  'use strict';
  const WLT = (globalThis.WLT = globalThis.WLT || {});

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function randomDelay(min = 800, max = 1500) {
    const lo = Math.min(min, max);
    const hi = Math.max(min, max);
    return sleep(lo + Math.random() * (hi - lo));
  }

  // predicate: fonksiyon ya da CSS seçici. Doğru (truthy) sonuç dönünce çözülür.
  function waitFor(predicateOrSelector, opts = {}) {
    const { timeout = 10000, interval = 100, root = document } = opts;
    const check =
      typeof predicateOrSelector === 'function'
        ? predicateOrSelector
        : () => root.querySelector(predicateOrSelector);
    return new Promise((resolve, reject) => {
      const start = Date.now();
      const tick = () => {
        let res;
        try {
          res = check();
        } catch (_) {
          res = null;
        }
        if (res) return resolve(res);
        if (Date.now() - start >= timeout) return reject(new Error('timeout'));
        setTimeout(tick, interval);
      };
      tick();
    });
  }

  function uuid() {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
      return globalThis.crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
  }

  const nowIso = () => new Date().toISOString();

  const pad = (n) => String(n).padStart(2, '0');

  // YYYY-MM-DD-HHmm (yerel saat)
  function fileStamp(date = new Date()) {
    return (
      date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
      '-' + pad(date.getHours()) + pad(date.getMinutes())
    );
  }

  function downloadJson(filename, obj) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Türkçe duyarlı küçük harfe çevirme (ICU'ya bağımlı olmadan)
  function trLower(s) {
    return String(s).replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase();
  }

  const TR_MONTHS = {
    ocak: 1, 'şubat': 2, subat: 2, mart: 3, nisan: 4, 'mayıs': 5, mayis: 5,
    haziran: 6, temmuz: 7, 'ağustos': 8, agustos: 8, 'eylül': 9, eylul: 9,
    ekim: 10, 'kasım': 11, kasim: 11, 'aralık': 12, aralik: 12,
  };

  // "14 Kasım 2026 tarihinde eklendi" -> "2026-11-14" | null
  function parseTrDate(raw) {
    if (!raw) return null;
    const m = String(raw).match(/(\d{1,2})\s+([^\s\d.,]+)\s+(\d{4})/);
    if (!m) return null;
    const month = TR_MONTHS[trLower(m[2])];
    const day = parseInt(m[1], 10);
    const year = parseInt(m[3], 10);
    if (!month || day < 1 || day > 31) return null;
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
    return year + '-' + pad(month) + '-' + pad(day);
  }

  const util = {
    debugEnabled: false,
    sleep, randomDelay, waitFor, uuid, nowIso, fileStamp, downloadJson, parseTrDate,
    debug(...args) {
      if (util.debugEnabled) console.log('[WLT]', ...args);
    },
    escapeHtml(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    },
  };

  WLT.util = util;
})();
