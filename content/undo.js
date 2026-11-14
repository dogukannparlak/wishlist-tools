// WLT.undo — bir taşıma batch'ini geri alır (ürünleri hedef listeden kaynağa geri TAŞIR). SİLME YOK.
(function () {
  'use strict';
  const WLT = (globalThis.WLT = globalThis.WLT || {});
  const dbg = (...a) => WLT.util && WLT.util.debug('[undo]', ...a);

  const ORIGIN = 'https://www.amazon.com.tr';
  const MAX_PAGES = 200;
  const PREVIEW_LIMIT = 20;

  const ui = () => WLT.ui || {};
  const toast = (m) => { if (ui().toast) ui().toast(m); else dbg('toast yok:', m); };

  // ASIN yoksa itemExternalId, o da yoksa başlık ile eşleştirme anahtarı.
  const keyOf = (x) => (x && (x.asin || x.itemExternalId || (x.title ? 'T:' + x.title : null))) || null;

  // ---- İş kurma ---------------------------------------------------------------
  // batch: WLT.store.getBatches() öğesi. previousBatches: önceki undo batch'lerini bulmak için (opsiyonel).
  function buildUndoJob(batch, previousBatches) {
    if (!batch) throw new Error('Batch bulunamadı');
    const done = new Set();
    for (const b of previousBatches || []) {
      if (b.type !== 'undo' || b.undoOf !== batch.batchId) continue;
      for (const e of b.entries || []) {
        if (e.status === 'success' || e.status === 'skipped') {
          const k = keyOf(e);
          if (k) done.add(k);
        }
      }
    }
    const seen = new Set();
    const items = [];
    for (const e of batch.entries || []) {
      if (e.status !== 'success') continue;
      const k = keyOf(e);
      if (k && (done.has(k) || seen.has(k))) continue;
      if (k) seen.add(k);
      items.push({
        itemId: null, // hedef listede ID değişir; ASIN ile bulunur
        asin: e.asin || null,
        itemExternalId: e.itemExternalId || null,
        title: e.title || '',
        status: 'pending',
        error: null,
      });
    }
    return {
      batchId: WLT.util.uuid(),
      type: 'undo',
      undoOf: batch.batchId,
      dryRun: false,
      source: { id: batch.target.id, name: batch.target.name },
      target: { id: batch.source.id, name: batch.source.name },
      createdAt: WLT.util.nowIso(),
      items,
    };
  }

  // ---- Özet modalı ------------------------------------------------------------
  function summaryBody(job, dryRun) {
    const root = document.createElement('div');
    const p1 = document.createElement('p');
    p1.textContent = `${job.items.length} ürün “${job.source.name}” listesinden “${job.target.name}” listesine geri taşınacak.`;
    root.append(p1);
    const ul = document.createElement('ul');
    for (const it of job.items.slice(0, PREVIEW_LIMIT)) {
      const li = document.createElement('li');
      li.textContent = it.title || it.asin || '(adsız ürün)';
      ul.append(li);
    }
    root.append(ul);
    if (job.items.length > PREVIEW_LIMIT) {
      const more = document.createElement('p');
      more.textContent = `…ve ${job.items.length - PREVIEW_LIMIT} tane daha`;
      root.append(more);
    }
    const note = document.createElement('p');
    note.textContent = dryRun
      ? 'Kuru çalıştırma: hiçbir şey taşınmayacak, sadece ne olacağını göstereceğim.'
      : 'Ürünler tek tek, aralarda kısa beklemeyle taşınır. Listede artık olmayan ürünler atlanır.';
    root.append(note);
    return root;
  }

  // ---- Başka sayfadayken dry-run: hedef listeyi yalnız oku (aynı origin GET) ----
  function toLocalPath(href) {
    const u = new URL(href, ORIGIN);
    if (u.origin !== ORIGIN) throw new Error('Farklı origin reddedildi');
    return u.pathname + u.search;
  }

  async function fetchDoc(path) {
    const res = await fetch(path, { method: 'GET', credentials: 'same-origin' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return new DOMParser().parseFromString(await res.text(), 'text/html');
  }

  // Listedeki ürünlerin anahtar kümesini döner; tamamlanamazsa throw.
  async function readListKeys(listId) {
    const keys = new Set();
    const itemIds = new Set();
    const seenUrls = new Set();
    let path = '/hz/wishlist/ls/' + listId;
    let pages = 0;
    while (pages < MAX_PAGES) {
      if (pages > 0) await WLT.util.randomDelay();
      seenUrls.add(path);
      const doc = await fetchDoc(path);
      pages++;
      dbg('kuru çalıştırma sayfa', pages);
      for (const li of doc.querySelectorAll(WLT.SEL.itemRow)) {
        itemIds.add(li.dataset.itemid);
        const a = WLT.dom.asinOf(li);
        if (a.asin) keys.add(a.asin);
        if (a.itemExternalId) keys.add(a.itemExternalId);
      }
      if (doc.querySelector(WLT.SEL.endOfListMarker) || doc.querySelector(WLT.SEL.emptyListSection)) return keys;
      const more = doc.querySelector(WLT.SEL.showMoreUrlInput)?.value;
      if (!more) throw new Error('Liste sonu işareti ya da sonraki sayfa bulunamadı');
      path = toLocalPath(more);
      if (seenUrls.has(path)) throw new Error('Sayfalama aynı adrese döndü');
    }
    throw new Error(MAX_PAGES + ' sayfa sınırına ulaşıldı');
  }

  async function dryRunRemote(job) {
    toast(`“${job.source.name}” listesine bakıyorum (sadece okuyorum, hiçbir şey taşımıyorum)…`);
    let keys;
    try {
      keys = await readListKeys(job.source.id);
    } catch (e) {
      toast('Kuru çalıştırma için liste okunamadı: ' + ((e && e.message) || e));
      return null;
    }
    const items = job.items.map((it) => {
      const present = (it.asin && keys.has(it.asin)) || (it.itemExternalId && keys.has(it.itemExternalId));
      return Object.assign({}, it, present
        ? { status: 'success', error: null }
        : { status: 'skipped', error: 'Ürün bu listede bulunamadı' });
    });
    const count = (s) => items.filter((i) => i.status === s).length;
    return {
      success: count('success'), error: 0, skipped: count('skipped'), items, pending: 0,
      batchId: job.batchId, type: 'undo', undoOf: job.undoOf, dryRun: true,
      source: job.source, target: job.target, cancelled: false, aborted: false,
    };
  }

  // ---- Başlat -----------------------------------------------------------------
  async function start(batchId, opts) {
    const dryRun = !!(opts && opts.dryRun);
    const store = WLT.store;
    const batches = await store.getBatches();
    const batch = batches.find((b) => b.batchId === batchId);
    if (!batch) { toast('Bu işlem günlükte bulunamadı, geri alamam.'); return null; }
    if (batch.type === 'undo') { toast('Geri almayı geri alamam; istersen ürünleri elle yeniden taşıyabilirsin.'); return null; }
    if (!batch.source || !batch.target || !batch.source.id || !batch.target.id) {
      toast('Bu işlemin liste bilgisi eksik, geri alamam.');
      return null;
    }

    const job = buildUndoJob(batch, batches);
    if (!job.items.length) { toast('Geri alınacak ürün kalmadı, her şey zaten yerinde. 🎉'); return null; }

    const existing = await store.getJob();
    if (existing) {
      toast('Yarım kalan bir iş var. Önce onu bitir ya da vazgeç, sonra geri alalım.');
      return null;
    }
    if (WLT.mover && WLT.mover.isRunning()) { toast('Şu an başka bir iş sürüyor, bitince tekrar dene.'); return null; }

    const choice = await ui().confirm({
      title: dryRun ? 'Geri almayı kuru çalıştıralım mı?' : 'Geri alalım mı?',
      body: summaryBody(job, dryRun),
      buttons: [
        { id: 'go', label: dryRun ? 'Kuru çalıştır' : 'Geri al', primary: true },
        { id: 'cancel', label: 'Vazgeç' },
      ],
    });
    if (choice !== 'go') return null;

    const samePage = WLT.dom.currentListId() === job.source.id;

    if (dryRun) {
      job.dryRun = true;
      let summary;
      try {
        // Aynı sayfada mover kuru çalıştırması wlt_job'a / günlüğe yazmaz.
        summary = samePage ? await WLT.mover.runJob(job) : await dryRunRemote(job);
      } catch (e) {
        toast('Kuru çalıştırma başlamadı: ' + ((e && e.message) || e));
        return null;
      }
      if (summary) ui().showResult(summary);
      return summary;
    }

    job.dryRun = false;
    job.autoStart = true;
    job.autoStartAt = WLT.util.nowIso();
    await store.setJob(job);

    if (samePage) {
      let summary;
      try {
        summary = await WLT.mover.runJob(job);
      } catch (e) {
        toast('Bir şeyler ters gitti, ama kaldığın yerden devam edebilirsin. (' + ((e && e.message) || e) + ')');
        return null;
      }
      ui().showResult(summary);
      return summary;
    }

    toast(`Geri alma için “${job.source.name}” listesine gidiyorum…`);
    // content.js o sayfada job'u görüp (autoStart) otomatik devam ettirir.
    setTimeout(() => { location.href = '/hz/wishlist/ls/' + job.source.id; }, 600);
    return null;
  }

  WLT.undo = { buildUndoJob, start };
})();
