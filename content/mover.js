// Taşıma motoru: Amazon'un kendi "Taşı" arayüzünü otomatikleştirir. SİLME YOK.
(function () {
  'use strict';
  const WLT = (globalThis.WLT = globalThis.WLT || {});
  const U = () => WLT.util;
  const SEL = () => WLT.SEL;
  const dbg = (...a) => WLT.util && WLT.util.debug('[mover]', ...a);

  // ---- Başarı tespiti (ilk gerçek testte kalibre edilecek) -------------------
  const SUCCESS_CHECK = {
    timeoutMs: 8000,
    intervalMs: 150,
    successPattern: /taşındı/i,
    errorPattern: /hata|başarısız|yapılamadı|gerçekleştirilemedi|tekrar dene|something went wrong/i,
    text(el) {
      return (el && el.textContent ? el.textContent : '').replace(/\s+/g, ' ').trim();
    },
    liveRow(id) {
      return document.querySelector(`${SEL().itemRow}[data-itemid="${id}"]`);
    },
    snapshot(li, id) {
      return {
        alert: this.text(li.querySelector(SEL().moveErrorAlert)),
        hadMovedText: this.successPattern.test(this.text(li)),
      };
    },
    isHidden(li) {
      if (li.hidden || li.getAttribute('aria-hidden') === 'true') return true;
      const cs = getComputedStyle(li);
      if (cs.display === 'none' || cs.visibility === 'hidden') return true;
      return li.getClientRects().length === 0;
    },
    // {ok:true, signal} | {ok:false, error} | null (henüz belirsiz)
    // Kalibrasyon (2026-11-15, gerçek taşıma): Amazon satırın içeriğini
    // `.a-alert-inline-success` kutusuyla değiştirir: "<Hedef> hedefine taşındı",
    // yanında `#itemMovedTo_*`. Yalnız bu açık sinyal başarı sayılır; satırın
    // kaybolması/gizlenmesi tek başına başarı DEĞİLDİR (zaman aşımına düşer).
    detect(li, id, snap) {
      const live = li.isConnected ? li : this.liveRow(id);
      if (!live) return null;
      const ok = live.querySelector(SEL().moveSuccessAlert);
      if (ok && this.successPattern.test(this.text(ok))) return { ok: true, signal: 'success-alert' };
      const bad = live.querySelector(SEL().moveErrorAlert);
      const badText = this.text(bad);
      if (badText && badText !== snap.alert) return { ok: false, error: 'Amazon bir uyarı gösterdi: ' + badText.slice(0, 160) };
      return null;
    },
    async wait(li, id, snap) {
      const t0 = Date.now();
      while (Date.now() - t0 < this.timeoutMs) {
        const r = this.detect(li, id, snap);
        if (r) {
          dbg(id, 'başarı sinyali sonucu', r);
          if (r.ok) return r.signal;
          throw new Error(r.error);
        }
        await U().sleep(this.intervalMs);
      }
      const err = new Error(
        'Taşıma onaylanamadı (' + this.timeoutMs / 1000 + ' sn). Ürün yine de taşınmış olabilir; listeyi yenileyip kontrol et.'
      );
      err.timeout = true;
      throw err;
    },
  };

  // ---- Güvenlik: yasaklı öğelere asla tıklama --------------------------------
  function assertSafe(el) {
    if (!el) throw new Error('Tıklanacak öğe yok');
    const bad = SEL().FORBIDDEN.some((s) => {
      try { return el.matches(s) || !!el.closest(s); } catch (_) { return false; }
    });
    const idAttr = (el.id || '') + ' ' + (el.getAttribute('data-action') || '') + ' ' + (el.getAttribute('name') || '');
    if (bad || /delete/i.test(idAttr)) throw new Error('Güvenlik: silme öğesine tıklanmaz');
  }
  function safeClick(el) {
    assertSafe(el);
    el.click();
  }

  function closePopover() {
    try {
      const b = document.querySelector(SEL().popoverCloseButton);
      if (b) safeClick(b);
    } catch (_) { /* en iyi çaba */ }
  }

  // ---- Tek ürünü taşı --------------------------------------------------------
  async function moveItemViaUI(li, destListId) {
    const id = li && li.dataset && li.dataset.itemid;
    if (!id) throw new Error('Ürün kimliği okunamadı');
    if (!destListId) throw new Error('Hedef liste belirtilmedi');
    dbg(id, 'taşıma başlıyor ->', destListId);
    try { li.scrollIntoView({ block: 'center' }); } catch (_) { /* yoksay */ }

    const snap = SUCCESS_CHECK.snapshot(li, id);
    const { asin } = WLT.dom.asinOf(li); // tıklamadan önce oku: taşınınca satır içeriği değişir
    const sourceListId = WLT.dom.currentListId();
    const btn = li.querySelector(SEL().moveButtonClickable(id)) || li.querySelector(SEL().moveButton(id));
    if (!btn) throw new Error('Bu ürünün "Taşı" düğmesi bulunamadı');
    dbg(id, 'taşı düğmesine tıklanıyor');
    safeClick(btn);

    let row;
    try {
      row = await U().waitFor(() => document.querySelector(SEL().moveTargetRow(id, destListId)), { timeout: 8000 });
    } catch (_) {
      closePopover();
      throw new Error('Hedef liste açılan menüde bulunamadı (menü yüklenmemiş ya da liste artık yok olabilir)');
    }
    dbg(id, 'hedef satır bulundu');
    const clickable = row.closest(SEL().moveTargetRowClickableAncestor) || row;
    // DİKKAT: bu tıklama taşımayı hemen yapar.
    safeClick(clickable);
    dbg(id, 'hedef satıra tıklandı, sinyal bekleniyor');

    try {
      const signal = await SUCCESS_CHECK.wait(li, id, snap);
      dbg(id, 'taşındı, sinyal:', signal);
    } catch (e) {
      if (!e || !e.timeout || !asin || !sourceListId) throw e;
      // Sinyal gelmedi: kaynak listeyi sunucudan oku (yalnız GET). ASIN yoksa taşınmış demektir.
      dbg(id, 'zaman aşımı, kaynak liste sunucudan doğrulanıyor');
      let asins;
      try { asins = await readListAsins(sourceListId); } catch (_) { throw e; }
      if (asins && !asins.has(asin)) { dbg(id, 'doğrulandı: kaynakta yok, taşınmış'); return; }
      throw e;
    } finally {
      closePopover();
    }
  }

  // Bir listenin tüm ASIN'lerini sunucudan okur (aynı origin GET, sayfalar arası randomDelay).
  // Liste sonuna ulaşılamazsa null döner (emin olunamadı).
  async function readListAsins(listId) {
    const out = new Set();
    let path = '/hz/wishlist/ls/' + encodeURIComponent(listId);
    for (let page = 0; page < 200 && path; page++) {
      if (page) await U().randomDelay();
      const url = new URL(path, location.origin);
      if (url.origin !== location.origin) return null;
      const res = await fetch(url.href, { method: 'GET', credentials: 'same-origin' });
      if (!res.ok) return null;
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
      doc.querySelectorAll(SEL().itemRow).forEach((li) => { const a = WLT.dom.asinOf(li).asin; if (a) out.add(a); });
      if (doc.querySelector(SEL().endOfListMarker) || doc.querySelector(SEL().emptyListSection)) return out;
      const next = doc.querySelector(SEL().showMoreUrlInput)?.value;
      if (!next || next === path) return null;
      path = next;
    }
    return null;
  }

  // ---- Satır bulma / tembel yükleme -----------------------------------------
  function allRows() {
    return [...document.querySelectorAll(`${SEL().itemsContainer} ${SEL().itemRow}`)];
  }
  function lookup(ref) {
    const rows = allRows();
    if (ref.itemId) {
      const r = rows.find((li) => li.dataset.itemid === ref.itemId);
      if (r) return r;
    }
    if (ref.asin) {
      const r = rows.find((li) => WLT.dom.asinOf(li).asin === ref.asin);
      if (r) return r;
    }
    if (ref.itemExternalId) return rows.find((li) => WLT.dom.asinOf(li).itemExternalId === ref.itemExternalId) || null;
    return null;
  }
  const atEnd = () => !!document.querySelector(SEL().endOfListMarker) || !!document.querySelector(SEL().emptyListSection);

  async function loadMore() {
    const n = allRows().length;
    const grew = () => allRows().length > n || atEnd();
    const bottom = () => window.scrollTo({ top: document.documentElement.scrollHeight });
    bottom();
    try { await U().waitFor(grew, { timeout: 4000, interval: 150 }); return true; } catch (_) { /* dene */ }
    window.scrollBy(0, -400);
    await U().sleep(200);
    bottom();
    try { await U().waitFor(grew, { timeout: 4000, interval: 150 }); return true; } catch (_) { return false; }
  }

  // Liste sonuna kadar yükler; yüklü satır sayısını döner.
  async function loadAll({ maxRounds = 300 } = {}) {
    let rounds = 0;
    while (!atEnd() && rounds++ < maxRounds) {
      dbg('loadAll turu', rounds, allRows().length);
      if (!(await loadMore())) break;
    }
    return allRows().length;
  }

  async function ensureLoaded(ref) {
    let li = lookup(ref);
    let rounds = 0;
    while (!li && !atEnd() && rounds++ < 300) {
      if (!(await loadMore())) break;
      li = lookup(ref);
    }
    return li || lookup(ref);
  }
  const findItemRow = (ref) => ensureLoaded(ref);

  // ---- Genel iş motoru -------------------------------------------------------
  let cancelled = false;
  let running = false;
  // Sekme kilidi: her sekmenin rastgele kimliği; heartbeat bu süreden eskiyse kilit bırakılmış sayılır.
  const TAB_NONCE = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const LOCK_STALE_MS = 45000;
  const emit = (detail) => {
    try { document.dispatchEvent(new CustomEvent('wlt:job', { detail })); } catch (_) { /* yoksay */ }
  };

  function logEntry(job, item, li, status, error) {
    const a = li ? WLT.dom.asinOf(li) : { asin: null, itemExternalId: null };
    return {
      id: U().uuid(),
      ts: U().nowIso(),
      batchId: job.batchId,
      type: job.type === 'undo' ? 'undo' : 'move',
      undoOf: job.undoOf || null,
      itemId: (li && li.dataset.itemid) || item.itemId || '',
      asin: item.asin || a.asin || null,
      itemExternalId: item.itemExternalId || a.itemExternalId || null,
      title: item.title || '',
      source: { id: job.source.id, name: job.source.name },
      target: { id: job.target.id, name: job.target.name },
      status,
      error: error || null,
    };
  }

  function summarize(job, extra) {
    const c = { success: 0, error: 0, skipped: 0 };
    for (const it of job.items) if (c[it.status] !== undefined) c[it.status]++;
    return Object.assign(
      {
        success: c.success, error: c.error, skipped: c.skipped, items: job.items,
        pending: job.items.filter((i) => i.status === 'pending').length,
        batchId: job.batchId, type: job.type, undoOf: job.undoOf || null, dryRun: !!job.dryRun,
        source: job.source, target: job.target, cancelled: false, aborted: false,
      },
      extra || {}
    );
  }

  async function runJob(job, { onProgress, onItemDone } = {}) {
    if (running) throw new Error('Zaten çalışan bir iş var');
    running = true;
    cancelled = false;
    const store = WLT.store;
    const total = job.items.length;
    const countDone = () => job.items.filter((i) => i.status !== 'pending').length;
    let consecutiveErrors = 0;
    let aborted = false;
    emit({ phase: 'start', job: { type: job.type, dryRun: !!job.dryRun, total, source: job.source, target: job.target } });
    try {
      if (!job.dryRun) {
        // Sekme kilidi: aynı iş başka sekmede canlıysa (taze heartbeat) burada başlatma.
        const stored = await store.getJob();
        const l = stored && stored.batchId === job.batchId && stored.lock;
        if (l && l.owner !== TAB_NONCE && Date.now() - l.at < LOCK_STALE_MS) {
          throw new Error('Bu iş şu an başka bir sekmede sürüyor. O sekmeyi kapatırsan ' + LOCK_STALE_MS / 1000 + ' sn sonra buradan devam edebilirsin.');
        }
        job.lock = { owner: TAB_NONCE, at: Date.now() };
        await store.setJob(job);
      }
      for (let i = 0; i < job.items.length; i++) {
        if (cancelled) break;
        const item = job.items[i];
        if (item.status !== 'pending') continue;
        const prog = (phase, status) => {
          const d = { phase, index: i, total, done: countDone(), item, status, type: job.type, dryRun: !!job.dryRun };
          emit(Object.assign({}, d, { phase: 'progress', sub: phase }));
          if (onProgress) { try { onProgress(d); } catch (_) { /* yoksay */ } }
        };
        prog('item-start');
        if (!job.dryRun) {
          job.lock = { owner: TAB_NONCE, at: Date.now() };
          try { await store.patchJob({ lock: job.lock }); } catch (_) { /* heartbeat en iyi çaba */ }
        }
        dbg('ürün', i + 1, '/', total, item.title);

        let status;
        let error = null;
        let li = null;
        let didRealMove = false;
        try {
          li = await findItemRow(item);
          // Geri almada itemId boş gelir (ASIN ile bulunur): bulunan satırın ID'sini yaz ki günlük ve arayüz doğru satırı göstersin.
          if (li && !item.itemId) item.itemId = li.dataset.itemid;
          if (!li) {
            status = 'skipped';
            error = 'Ürün bu listede bulunamadı';
          } else if (job.dryRun) {
            status = 'success';
          } else {
            didRealMove = true;
            await moveItemViaUI(li, job.target.id);
            status = 'success';
          }
        } catch (e) {
          status = 'error';
          error = (e && e.message) || String(e);
          dbg('hata', item.title, error);
        }

        item.status = status;
        item.error = error;
        if (!job.dryRun) {
          try {
            await store.updateJobItem(i, { status, error, itemId: item.itemId });
            await store.appendLog([logEntry(job, item, li, status, error)]);
          } catch (e) {
            dbg('kayıt yazılamadı', e);
          }
        }
        consecutiveErrors = status === 'error' ? consecutiveErrors + 1 : 0;
        prog('item-done', status);
        if (onItemDone) { try { onItemDone(item, i); } catch (_) { /* yoksay */ } }

        if (consecutiveErrors >= 3) {
          aborted = true;
          dbg('art arda 3 hata, iş durduruldu');
          break;
        }
        const more = job.items.slice(i + 1).some((x) => x.status === 'pending');
        if (more && !cancelled && didRealMove) await U().randomDelay();
      }

      const wasCancelled = cancelled;
      const left = job.items.some((x) => x.status === 'pending');
      if (!job.dryRun && !wasCancelled && !aborted && !left) await store.clearJob();
      return summarize(job, { cancelled: wasCancelled, aborted });
    } finally {
      if (!job.dryRun && job.lock && job.lock.owner === TAB_NONCE) {
        try { await store.patchJob({ lock: null }); } catch (_) { /* iş zaten silinmiş olabilir */ }
      }
      running = false;
      cancelled = false;
      emit({ phase: 'end' });
    }
  }

  const cancel = () => { if (running) cancelled = true; };
  const isRunning = () => running;
  const currentPageMatches = (job) => !!job && !!job.source && WLT.dom.currentListId() === job.source.id;

  WLT.mover = {
    moveItemViaUI, findItemRow, ensureLoaded, loadAll, runJob, cancel, isRunning,
    currentPageMatches, SUCCESS_CHECK,
  };
})();
