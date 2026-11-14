// WLT.backup — tüm listeleri aynı origin'e yalnız GET ile okuyup JSON yedek indirir.
(function () {
  'use strict';
  const WLT = (globalThis.WLT = globalThis.WLT || {});

  const ORIGIN = 'https://www.amazon.com.tr';
  const MAX_PAGES = 200;

  function toLocalPath(href) {
    const u = new URL(href, ORIGIN);
    if (u.origin !== ORIGIN) throw new Error('Farklı origin reddedildi');
    return u.pathname + u.search;
  }

  async function fetchDoc(path) {
    const res = await fetch(path, { method: 'GET' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const html = await res.text();
    return new DOMParser().parseFromString(html, 'text/html');
  }

  function toBackupItem(li, doc) {
    const r = WLT.dom.readItem(li, doc);
    return {
      itemId: r.itemId, asin: r.asin, itemExternalId: r.itemExternalId,
      title: r.title, url: r.url, price: r.price,
      addedDate: { raw: r.addedDateRaw, iso: WLT.util.parseTrDate(r.addedDateRaw) },
      comment: r.comment, requested: r.requested, purchased: r.purchased, priority: r.priority,
    };
  }

  // Tek listeyi sayfalayarak okur. Hata olursa complete:false döner.
  async function backupList(list, state) {
    const result = {
      id: list.id, name: list.name, url: '/hz/wishlist/ls/' + list.id,
      itemCount: 0, complete: false, pagesFetched: 0, items: [], duplicates: 0, warnings: [],
    };
    const seen = new Set();
    const seenUrls = new Set();
    let nextPath = result.url;

    try {
      while (result.pagesFetched < MAX_PAGES) {
        if (!state.firstFetch) await WLT.util.randomDelay();
        state.firstFetch = false;
        seenUrls.add(nextPath);
        const doc = await fetchDoc(nextPath);
        result.pagesFetched++;
        WLT.util.debug('yedek sayfa', list.id, result.pagesFetched);

        for (const li of doc.querySelectorAll(WLT.SEL.itemRow)) {
          const item = toBackupItem(li, doc);
          if (seen.has(item.itemId)) { result.duplicates++; continue; }
          seen.add(item.itemId);
          result.items.push(item);
        }
        state.itemsSoFar = state.baseItems + result.items.length;
        if (state.onProgress) {
          state.onProgress({
            listIndex: state.listIndex, listCount: state.listCount,
            listName: list.name, itemsSoFar: state.itemsSoFar,
          });
        }

        const ended = !!doc.querySelector(WLT.SEL.endOfListMarker);
        const empty = !!doc.querySelector(WLT.SEL.emptyListSection);
        if (ended || (empty && result.items.length === 0)) {
          result.complete = true;
          break;
        }
        const more = doc.querySelector(WLT.SEL.showMoreUrlInput)?.value;
        if (!more) {
          result.warnings.push("'" + list.name + "': liste sonu işareti yok ve sonraki sayfa bulunamadı.");
          break;
        }
        nextPath = toLocalPath(more);
        if (seenUrls.has(nextPath)) {
          result.warnings.push("'" + list.name + "': sayfalama aynı adrese döndü, durduruldu.");
          break;
        }
      }
      if (!result.complete && result.pagesFetched >= MAX_PAGES) {
        result.warnings.push("'" + list.name + "': " + MAX_PAGES + " sayfa sınırına ulaşıldı.");
      }
    } catch (err) {
      result.complete = false;
      result.warnings.push("'" + list.name + "' okunurken hata: " + (err && err.message ? err.message : err));
    }

    if (result.duplicates > 0) {
      result.warnings.push("'" + list.name + "': " + result.duplicates + ' tekrar eden ürün atlandı.');
    }
    result.itemCount = result.items.length;
    return result;
  }

  async function run(opts = {}) {
    const lists = opts.lists && opts.lists.length ? opts.lists : WLT.dom.myLists();
    const state = {
      onProgress: opts.onProgress, listCount: lists.length, listIndex: 0,
      baseItems: 0, itemsSoFar: 0, firstFetch: true,
    };
    const outLists = [];
    const warnings = [];
    if (!lists.length) warnings.push('Hiç liste bulunamadı; yedek boş.');

    for (let i = 0; i < lists.length; i++) {
      state.listIndex = i;
      state.baseItems = state.itemsSoFar;
      const r = await backupList(lists[i], state);
      warnings.push(...r.warnings);
      if (!r.complete && !r.warnings.length) warnings.push("'" + r.name + "' listesi tamamlanamadı.");
      delete r.warnings;
      delete r.duplicates;
      outLists.push(r);
    }

    let version = 'unknown';
    try { version = chrome.runtime.getManifest().version; } catch (_) { /* sürüm okunamadı */ }

    const totalItems = outLists.reduce((n, l) => n + l.itemCount, 0);
    const backup = {
      schemaVersion: 1,
      exportedAt: WLT.util.nowIso(),
      source: ORIGIN,
      tool: { name: 'wishlist-tools', version },
      lists: outLists,
      verification: {
        listCount: outLists.length,
        totalItems,
        allComplete: outLists.length > 0 && outLists.every((l) => l.complete),
        warnings,
      },
    };

    const filename = 'wishlist-backup-' + WLT.util.fileStamp() + '.json';
    WLT.util.downloadJson(filename, backup);
    // Yalnız eksiksiz yedek "yedek alındı" sayılır (taşıma öncesi kapı buna bakar).
    if (backup.verification.allComplete) {
      await WLT.store.setSettings({ lastBackupAt: backup.exportedAt, lastBackupFile: filename });
    }
    return backup;
  }

  WLT.backup = { run, MAX_PAGES };
})();
