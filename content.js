// Sayfa arayüzü: onay kutuları, araç çubuğu, modallar, ilerleme, sonuç paneli, yarım iş bandı.
// ASLA silme yok: yalnız Amazon'un "Taşı" arayüzü (content/mover.js) kullanılır.
(function () {
  'use strict';
  const WLT = (globalThis.WLT = globalThis.WLT || {});
  const U = WLT.util;
  const SEL = WLT.SEL;
  const dbg = (...a) => U.debug('[ui]', ...a);
  const tr = (s) => String(s || '').toLocaleLowerCase('tr');

  // ---- küçük DOM yardımcısı ------------------------------------------------
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (v === true) el.setAttribute(k, '');
        else el.setAttribute(k, v);
      }
    }
    for (const kid of kids.flat()) if (kid != null) el.append(kid.nodeType ? kid : String(kid));
    return el;
  }

  // ======================= WLT.ui (modal / toast / sonuç) =====================
  function confirmModal(opts) {
    const o = opts || {};
    const buttons = o.buttons && o.buttons.length ? o.buttons : [{ id: 'ok', label: 'Tamam', primary: true }];
    return new Promise((resolve) => {
      const prevFocus = document.activeElement;
      const body = h('div', { class: 'wlt-modal-body' });
      if (o.body && o.body.nodeType) body.append(o.body);
      else for (const para of String(o.body || '').split(/\n\n+/)) body.append(h('p', { text: para }));
      let overlay;
      const finish = (id) => {
        document.removeEventListener('keydown', onKey, true);
        overlay.remove();
        try { prevFocus && prevFocus.focus && prevFocus.focus(); } catch (_) { /* yoksay */ }
        resolve(id);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); finish(null); }
      };
      const btnEls = buttons.map((b) =>
        h('button', { type: 'button', class: 'wlt-btn' + (b.primary ? ' wlt-btn-primary' : ''), text: b.label, onclick: () => finish(b.id) })
      );
      overlay = h(
        'div',
        { class: 'wlt-overlay', role: 'dialog', 'aria-modal': 'true' },
        h('div', { class: 'wlt-modal' }, h('h2', { text: o.title || '' }), body, h('div', { class: 'wlt-modal-actions' }, btnEls))
      );
      overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) finish(null); });
      document.addEventListener('keydown', onKey, true);
      document.body.append(overlay);
      (btnEls[buttons.findIndex((b) => b.primary)] || btnEls[0]).focus();
    });
  }

  function toast(msg) {
    const el = h('div', { class: 'wlt-toast', role: 'status', text: msg });
    document.body.append(el);
    setTimeout(() => el.remove(), 4500);
  }

  function showResult(summary) {
    const s = summary || {};
    document.querySelectorAll('.wlt-result').forEach((n) => n.remove());
    const items = s.items || [];
    const by = (st) => items.filter((i) => i.status === st);
    const ok = by('success'), err = by('error'), skip = by('skipped');
    const verb = s.type === 'undo' ? 'geri taşındı' : 'taşındı';
    const panel = h('div', { class: 'wlt-result', role: 'status' });
    const title = s.dryRun ? 'Kuru çalıştırma bitti' : s.cancelled ? 'İşlem durduruldu' : s.aborted ? 'İşlem yarıda kesildi' : 'İş bitti';
    panel.append(h('h3', { text: title }));
    const sub = [];
    if (s.source && s.target) sub.push(`“${s.source.name}” → “${s.target.name}”`);
    if (s.dryRun) sub.push('Hiçbir şey taşınmadı, günlüğe de yazılmadı.');
    if (s.aborted) sub.push('Art arda 3 hata aldım, durdum. Amazon arayüzü değişmiş olabilir.');
    if (s.pending) sub.push(`${s.pending} ürün bekliyor; kaldığın yerden devam edebilirsin.`);
    if (sub.length) panel.append(h('div', { class: 'wlt-result-sub', text: sub.join(' ') }));
    panel.append(
      h('div', { class: 'wlt-counts' },
        h('span', { class: 'wlt-c-ok', text: `✅ ${ok.length}` }),
        h('span', { class: 'wlt-c-err', text: `❌ ${err.length}` }),
        h('span', { class: 'wlt-c-skip', text: `⏭ ${skip.length}` }))
    );
    const section = (label, arr, open) => {
      if (!arr.length) return;
      const ul = h('ul');
      for (const it of arr) {
        const li = h('li', { text: it.title || it.asin || it.itemId || '(adsız ürün)' });
        if (it.error) li.append(h('span', { class: 'wlt-li-err', text: it.error }));
        ul.append(li);
      }
      panel.append(h('details', { open: open }, h('summary', { text: `${label} (${arr.length})` }), ul));
    };
    section(s.dryRun ? 'Taşınacaktı' : `Başarıyla ${verb}`, ok, false);
    section('Taşınamayan', err, true);
    section('Atlanan', skip, true);

    const actions = h('div', { class: 'wlt-result-actions' });
    if (err.length && !s.dryRun && s.source && WLT.dom.currentListId() === s.source.id && !busy()) {
      actions.append(
        h('button', {
          type: 'button', class: 'wlt-btn', text: 'Hatalıları tekrar dene',
          onclick: () => { panel.remove(); retryErrors(s); },
        })
      );
    }
    actions.append(h('button', { type: 'button', class: 'wlt-btn wlt-btn-primary', text: 'Kapat', onclick: () => panel.remove() }));
    panel.append(actions);
    document.body.append(panel);
    refreshBanner();
  }

  WLT.ui = Object.assign(WLT.ui || {}, { confirm: confirmModal, toast, showResult });

  // ======================= durum =============================================
  const selected = new Set(); // itemId
  let backupRunning = false;
  let loadingAll = false;
  let settings = { dryRun: false, debug: false, lastBackupAt: null };
  let bar = null;
  const refs = {};
  const busy = () => backupRunning || loadingAll || !!(WLT.mover && WLT.mover.isRunning());

  const rows = () => [...document.querySelectorAll(`${SEL.itemsContainer} ${SEL.itemRow}:not(.wlt-moved)`)];
  const currentName = () => WLT.dom.currentListName() || 'Bu liste';

  // ======================= onay kutuları =====================================
  function setSelected(li, on) {
    const id = li.dataset.itemid;
    if (!id) return;
    if (on) selected.add(id); else selected.delete(id);
    li.classList.toggle('wlt-selected', on);
    const cb = li.querySelector('.wlt-cb');
    if (cb) cb.checked = on;
  }

  // Taşınan satır Amazon'da "taşındı" kutusuyla sayfada kalır: seçimden çıkar, bir daha seçilemesin.
  // (Taşıma, geri alma ve devam ettirme yollarının hepsi wlt:job olayından buraya gelir.)
  function markMoved(itemId) {
    const li = document.querySelector(`${SEL.itemRow}[data-itemid="${itemId}"]`);
    if (li) { setSelected(li, false); li.classList.add('wlt-moved'); li.querySelector('.wlt-cb-wrap')?.remove(); }
    selected.delete(itemId);
    updateCount();
  }

  function decorate(li) {
    if (li.dataset.wltCb || !li.dataset.itemid) return;
    li.dataset.wltCb = '1';
    li.classList.add('wlt-has-cb');
    const cb = h('input', { type: 'checkbox', class: 'wlt-cb', 'aria-label': 'Bu ürünü seç' });
    const wrap = h('label', { class: 'wlt-cb-wrap', title: 'Taşımak için seç' }, cb);
    wrap.addEventListener('click', (e) => e.stopPropagation());
    cb.addEventListener('change', () => { setSelected(li, cb.checked); updateCount(); });
    li.prepend(wrap);
    if (selected.has(li.dataset.itemid)) setSelected(li, true);
  }

  function updateCount() {
    const present = new Set(rows().map((r) => r.dataset.itemid));
    for (const id of [...selected]) if (!present.has(id)) selected.delete(id);
    if (!refs.count) return;
    const key = selected.size + '/' + present.size;
    if (refs.count.dataset.k !== key) {
      refs.count.dataset.k = key;
      refs.count.replaceChildren(`${selected.size} seçili `, h('small', { text: `· ${present.size} ürün yüklü` }));
    }
    const b = busy();
    refs.move.disabled = b || selected.size === 0;
    for (const k of ['all', 'clear', 'search', 'backup']) refs[k].disabled = b;
    refs.target.disabled = b;
  }

  // ======================= araç çubuğu =======================================
  function targetLists() {
    const cur = WLT.dom.currentListId();
    return WLT.dom.myLists().filter((l) => l.id !== cur);
  }

  function refreshTargets() {
    if (!refs.target) return;
    const keep = refs.target.value;
    const lists = targetLists();
    refs.target.replaceChildren(h('option', { value: '', text: lists.length ? 'Hedef liste seç…' : 'Liste bulunamadı' }));
    for (const l of lists) refs.target.append(h('option', { value: l.id, text: l.name }));
    if (keep && lists.some((l) => l.id === keep)) refs.target.value = keep;
  }

  async function withAllLoaded(fn) {
    loadingAll = true;
    updateCount();
    const y = window.scrollY;
    toast('Listenin tamamı yükleniyor, bir dakika…');
    try { await WLT.mover.loadAll(); } finally { loadingAll = false; }
    window.scrollTo({ top: y });
    await new Promise((r) => requestAnimationFrame(r));
    scan();
    fn();
    updateCount();
  }

  function buildToolbar() {
    refs.all = h('button', { type: 'button', class: 'wlt-btn', text: 'Tümünü seç',
      onclick: () => withAllLoaded(() => { rows().forEach((li) => setSelected(li, true)); }) });
    refs.clear = h('button', { type: 'button', class: 'wlt-btn', text: 'Seçimi temizle',
      onclick: () => { rows().forEach((li) => setSelected(li, false)); selected.clear(); updateCount(); } });
    refs.count = h('span', { class: 'wlt-count' });
    refs.query = h('input', { type: 'search', class: 'wlt-input', placeholder: 'Başlıkta ara (örn. kablo)', 'aria-label': 'Başlıkta ara' });
    refs.search = h('button', { type: 'button', class: 'wlt-btn', text: 'Eşleşenleri seç', onclick: selectMatches });
    refs.query.addEventListener('keydown', (e) => { if (e.key === 'Enter') selectMatches(); });
    refs.target = h('select', { class: 'wlt-select', 'aria-label': 'Hedef liste' });
    refs.target.addEventListener('focus', refreshTargets);
    refs.target.addEventListener('mousedown', refreshTargets);
    refs.target.addEventListener('change', updateCount);
    refs.dry = h('input', { type: 'checkbox' });
    refs.dry.addEventListener('change', () => WLT.store.setSettings({ dryRun: refs.dry.checked }));
    refs.move = h('button', { type: 'button', class: 'wlt-btn wlt-btn-primary', text: 'Seçilenleri taşı', onclick: onMoveClick });
    refs.backup = h('button', { type: 'button', class: 'wlt-btn', text: 'Tüm listeleri yedekle', onclick: () => runBackup() });

    bar = h('div', { class: 'wlt-toolbar', id: 'wlt-toolbar' },
      h('div', { class: 'wlt-row' }, refs.all, refs.clear, refs.count, h('span', { class: 'wlt-sep' }), refs.query, refs.search),
      h('div', { class: 'wlt-row' },
        h('label', { class: 'wlt-field' }, 'Hedef:', refs.target),
        h('label', { class: 'wlt-switch', title: 'Açıkken hiçbir şey taşınmaz, yalnız ne olacağı gösterilir' },
          refs.dry, h('span', { class: 'wlt-slider' }), h('span', { text: 'Dry-run' })),
        h('span', { class: 'wlt-spacer' }), refs.move, refs.backup)
    );
    refs.dry.checked = !!settings.dryRun;
    refreshTargets();
    return bar;
  }

  function mountToolbar() {
    const ul = document.querySelector(SEL.itemsContainer);
    if (!ul || !ul.parentElement) return false;
    if (!bar) buildToolbar();
    if (!bar.isConnected) ul.parentElement.insertBefore(bar, ul);
    return true;
  }

  async function selectMatches() {
    const q = tr(refs.query.value).trim();
    if (!q) { toast('Önce aranacak bir şey yaz.'); return; }
    const tokens = q.split(/\s+/);
    await withAllLoaded(() => {
      let n = 0;
      for (const li of rows()) {
        const it = WLT.dom.readItem(li);
        const hay = tr(`${it.title} ${it.asin || ''}`);
        if (tokens.every((t) => hay.includes(t))) { setSelected(li, true); n++; }
      }
      toast(n ? `${n} ürün eşleşti ve seçildi.` : 'Eşleşen ürün çıkmadı.');
    });
  }

  // ======================= ilerleme kartı ====================================
  let progEl = null;
  function progress(text, pct, cancellable) {
    if (!progEl) {
      progEl = {
        text: h('div', { class: 'wlt-progress-text' }),
        fill: h('div', { class: 'wlt-bar-fill' }),
        pct: h('span'),
        cancel: h('button', { type: 'button', class: 'wlt-btn', text: 'İptal', onclick: onCancel }),
      };
      progEl.root = h('div', { class: 'wlt-progress', role: 'status', 'aria-live': 'polite' },
        progEl.text, h('div', { class: 'wlt-bar' }, progEl.fill), h('div', { class: 'wlt-progress-foot' }, progEl.pct, progEl.cancel));
    }
    if (!progEl.root.isConnected) document.body.append(progEl.root);
    progEl.text.textContent = text;
    progEl.fill.style.width = Math.max(0, Math.min(100, pct || 0)) + '%';
    progEl.pct.textContent = pct != null ? Math.round(pct) + '%' : '';
    progEl.cancel.style.display = cancellable ? '' : 'none';
    progEl.cancel.disabled = false;
  }
  function progressHide() { if (progEl) progEl.root.remove(); }
  function onCancel() {
    WLT.mover.cancel();
    if (progEl) { progEl.cancel.disabled = true; progEl.text.textContent = 'Durduruyorum, o anki ürün bitince duracağım…'; }
  }

  document.addEventListener('wlt:job', (e) => {
    const d = e.detail || {};
    if (d.phase === 'start') {
      const j = d.job || {};
      progress(j.dryRun ? 'Kuru çalıştırma başlıyor…' : 'Hadi başlayalım…', 0, true);
    } else if (d.phase === 'progress') {
      const verb = d.dryRun ? 'Kuru çalıştırma' : d.type === 'undo' ? 'Geri taşınıyor' : 'Taşınıyor';
      const n = d.sub === 'item-done' ? d.done : Math.min(d.done + 1, d.total);
      const t = (d.item && (d.item.title || d.item.asin)) || '';
      progress(`${verb}: ${n}/${d.total} — ${t}`, d.total ? (d.done / d.total) * 100 : 0, true);
      if (d.sub === 'item-done' && !d.dryRun && d.status === 'success' && d.item && d.item.itemId) markMoved(d.item.itemId);
    } else if (d.phase === 'end') {
      progressHide();
    }
    updateCount();
  });

  // ======================= yedek =============================================
  async function runBackup() {
    if (busy()) { toast('Şu an başka bir iş sürüyor, bitince tekrar dene.'); return false; }
    backupRunning = true;
    updateCount();
    progress('Yedek alınıyor…', 0, false);
    try {
      const res = await WLT.backup.run({
        onProgress: (p) => {
          const pct = p.listCount ? (p.listIndex / p.listCount) * 100 : 0;
          progress(`Yedek: liste ${p.listIndex + 1}/${p.listCount} — ${p.listName} (${p.itemsSoFar} ürün)`, pct, false);
        },
      });
      progressHide();
      const w = (res && res.verification && res.verification.warnings) || [];
      if (w.length) {
        await confirmModal({
          title: 'Yedek alındı, ama bir not var',
          body: 'Yedeği indirdim; yalnız bazı listeleri tam doğrulayamadım:\n\n• ' + w.join('\n• '),
          buttons: [{ id: 'ok', label: 'Tamam', primary: true }],
        });
      } else {
        toast('Yedek hazır, indirilenlere bak. 🎉');
      }
      settings = Object.assign(settings, await WLT.store.getSettings());
      // Eksik yedekle taşımaya devam etme; kullanıcı isterse kapıda "yedeksiz devam"ı seçer.
      return !!(res && res.verification && res.verification.allComplete);
    } catch (e) {
      progressHide();
      toast('Yedek alınamadı: ' + ((e && e.message) || e));
      return false;
    } finally {
      backupRunning = false;
      updateCount();
    }
  }

  async function backupGate() {
    const s = await WLT.store.getSettings();
    if (s.lastBackupAt) return true;
    const c = await confirmModal({
      title: 'Önce yedek alalım mı?',
      body: 'Henüz hiç yedek almamışsın. Taşımadan önce tüm listelerinin bir kopyasını indirmek iyi fikir; bir şey ters giderse elinde olur.',
      buttons: [
        { id: 'backup', label: 'Yedekle ve devam et', primary: true },
        { id: 'skip', label: 'Bu sefer yedeksiz devam et' },
        { id: 'cancel', label: 'Vazgeç' },
      ],
    });
    if (c === 'backup') {
      if (await runBackup()) return true;
      // Yedek eksik/başarısız: kapıyı tekrar göster, sessizce geçme.
      return backupGate();
    }
    return c === 'skip';
  }

  // ======================= taşıma akışı ======================================
  async function startJob(job) {
    let summary = null;
    try {
      summary = await WLT.mover.runJob(job);
    } catch (e) {
      toast('Bir şeyler ters gitti, ama kaldığın yerden devam edebilirsin. (' + ((e && e.message) || e) + ')');
      await refreshBanner();
      return null;
    }
    updateCount();
    showResult(summary);
    return summary;
  }

  async function onMoveClick() {
    if (busy()) return;
    const lis = rows().filter((li) => selected.has(li.dataset.itemid));
    const targetId = refs.target.value;
    if (!lis.length) { toast('Önce taşınacak ürünleri seç.'); return; }
    if (!targetId) { toast('Hedef listeyi seçmeyi unutma.'); return; }
    const src = { id: WLT.dom.currentListId(), name: currentName() };
    const dst = targetLists().find((l) => l.id === targetId);
    if (!src.id || !dst) { toast('Liste bilgisi okunamadı, sayfayı yenileyip tekrar dene.'); return; }

    const s = await WLT.store.getSettings();
    settings = Object.assign(settings, s);
    const dry = !!s.dryRun;
    if (!dry && (await WLT.store.getJob())) {
      toast('Yarım kalan bir iş var. Önce onu bitir ya da vazgeç.');
      refreshBanner();
      return;
    }

    const items = lis.map((li) => {
      const it = WLT.dom.readItem(li);
      return { itemId: it.itemId, asin: it.asin, itemExternalId: it.itemExternalId, title: it.title, status: 'pending', error: null };
    });
    const preview = items.slice(0, 5).map((i) => '• ' + (i.title || i.asin || i.itemId)).join('\n') +
      (items.length > 5 ? `\n…ve ${items.length - 5} ürün daha` : '');
    const body = `${items.length} ürün, “${src.name}” listesinden “${dst.name}” listesine taşınacak.\n\n${preview}\n\n` +
      (dry
        ? 'Kuru çalıştırma: hiçbir şey taşınmayacak, yalnız ne olacağını göstereceğim.'
        : 'Ürünler tek tek, aralarda kısa beklemeyle taşınır. Sayfayı kapatırsan kaldığın yerden devam edebilirsin.');
    const c = await confirmModal({
      title: dry ? 'Kuru çalıştıralım mı?' : 'Hadi taşıyalım mı?',
      body,
      buttons: [{ id: 'go', label: dry ? 'Kuru çalıştır' : 'Hadi taşıyalım', primary: true }, { id: 'cancel', label: 'Vazgeç' }],
    });
    if (c !== 'go') return;
    if (!dry && !(await backupGate())) return;

    await startJob({
      batchId: U.uuid(), type: 'move', undoOf: null, dryRun: dry,
      source: src, target: { id: dst.id, name: dst.name }, createdAt: U.nowIso(), items,
    });
  }

  async function retryErrors(summary) {
    const items = summary.items.filter((i) => i.status === 'error').map((i) => Object.assign({}, i, { status: 'pending', error: null }));
    if (!items.length || busy()) return;
    if (await WLT.store.getJob()) {
      toast('Yarım kalan bir iş var; önce bandaki "Devam et" ya da "Hatalıları tekrar dene" ile onu bitir.');
      await refreshBanner();
      return;
    }
    const c = await confirmModal({
      title: 'Hatalıları tekrar deneyelim mi?',
      body: `${items.length} ürün, “${summary.source.name}” listesinden “${summary.target.name}” listesine yeniden taşınmaya çalışılacak (gerçek taşıma).`,
      buttons: [{ id: 'go', label: 'Tekrar dene', primary: true }, { id: 'cancel', label: 'Vazgeç' }],
    });
    if (c !== 'go') return;
    await startJob({
      batchId: U.uuid(), type: summary.type || 'move', undoOf: summary.undoOf || null, dryRun: false,
      source: summary.source, target: summary.target, createdAt: U.nowIso(), items,
    });
  }

  // ======================= yarım iş bandı ====================================
  let bannerEl = null;
  function clearBanner() { if (bannerEl) { bannerEl.remove(); bannerEl = null; } }

  async function refreshBanner() {
    clearBanner();
    if (busy()) return;
    let job;
    try { job = await WLT.store.getJob(); } catch (_) { return; }
    if (!job || !job.items) return;
    const pending = job.items.filter((i) => i.status === 'pending').length;
    const errors = job.items.filter((i) => i.status === 'error').length;
    if (!pending && !errors) { await WLT.store.clearJob(); return; }
    const total = job.items.length;
    const doneN = total - pending;
    const btn = (label, fn, primary) => h('button', { type: 'button', class: 'wlt-btn' + (primary ? ' wlt-btn-primary' : ''), text: label, onclick: fn });
    const discard = async () => {
      const c = await confirmModal({
        title: 'Yarım işten vazgeçelim mi?',
        body: 'Kalan ürünler taşınmayacak. Daha önce taşınanlar günlükte durur, hiçbir şey silinmez.',
        buttons: [{ id: 'yes', label: 'Evet, vazgeç', primary: true }, { id: 'no', label: 'Hayır' }],
      });
      if (c === 'yes') { await WLT.store.clearJob(); clearBanner(); }
    };
    const actions = [];
    let text;
    if (WLT.mover.currentPageMatches(job)) {
      text = `Yarım kalan iş var (${doneN}/${total}): “${job.source.name}” → “${job.target.name}”.`;
      if (pending) actions.push(btn('Devam et', () => resume(job), true));
      if (errors) actions.push(btn('Hatalıları tekrar dene', () => resume(job, true), !pending));
    } else {
      text = `Yarım kalan iş “${job.source.name}” listesinde (${doneN}/${total}).`;
      actions.push(btn('Oraya git', () => { location.href = '/hz/wishlist/ls/' + job.source.id; }, true));
    }
    actions.push(btn('Vazgeç', discard));
    bannerEl = h('div', { class: 'wlt-banner', role: 'status' }, h('div', { class: 'wlt-banner-text', text }), actions);
    document.body.append(bannerEl);
  }

  async function resume(job, retryOnly) {
    if (busy()) return;
    // Bant sayfa açılırken çizildi; başka sekme bu arada ilerlemiş olabilir → en güncel işi oku.
    const fresh = await WLT.store.getJob();
    if (!fresh || fresh.batchId !== job.batchId) { toast('Bu iş artık yok ya da değişmiş.'); await refreshBanner(); return; }
    job = fresh;
    const n = job.items.filter((i) => i.status === 'pending' || (retryOnly && i.status === 'error')).length;
    const c = await confirmModal({
      title: 'Kaldığımız yerden devam edelim mi?',
      body: `${n} ürün, “${job.source.name}” listesinden “${job.target.name}” listesine taşınacak (gerçek taşıma, kuru çalıştırma değil).`,
      buttons: [{ id: 'go', label: 'Devam et', primary: true }, { id: 'cancel', label: 'Vazgeç' }],
    });
    if (c !== 'go') return;
    clearBanner();
    if (retryOnly) job.items.forEach((i) => { if (i.status === 'error') { i.status = 'pending'; i.error = null; } });
    job.autoStart = false;
    job.dryRun = false;
    await WLT.store.setJob(job);
    await startJob(job);
  }

  async function checkJob() {
    let job;
    try { job = await WLT.store.getJob(); } catch (_) { return; }
    if (!job || !job.items) return;
    const pending = job.items.some((i) => i.status === 'pending');
    // autoStart yalnız taze işte geçerli (geri alma yönlendirmesinden hemen sonra).
    const fresh = job.autoStartAt && Date.now() - Date.parse(job.autoStartAt) < 2 * 60 * 1000;
    if (job.autoStart && !fresh) {
      job.autoStart = false;
      await WLT.store.setJob(job);
    }
    if (job.autoStart && fresh && pending && WLT.mover.currentPageMatches(job)) {
      job.autoStart = false; // yenilemede döngüye girmesin
      await WLT.store.setJob(job);
      try { await U.waitFor(SEL.itemsContainer, { timeout: 15000 }); } catch (_) { /* boş liste olabilir */ }
      dbg('autoStart ile devam');
      await startJob(job);
      return;
    }
    await refreshBanner();
  }

  // ======================= gözlemci ==========================================
  let scanQueued = false;
  function scan() {
    scanQueued = false;
    if (!document.querySelector(SEL.itemsContainer)) return;
    mountToolbar();
    rows().forEach(decorate);
    updateCount();
  }
  function queueScan() {
    if (scanQueued) return;
    scanQueued = true;
    requestAnimationFrame(scan);
  }
  function observe() {
    const ul = document.querySelector(SEL.itemsContainer);
    const root = (ul && ul.parentElement) || document.body;
    new MutationObserver(queueScan).observe(root, { childList: true, subtree: true });
  }

  // ======================= popup mesajları ===================================
  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || typeof msg.type !== 'string') return false;
      if (msg.type === 'WLT_PING') {
        sendResponse({ ok: true, listId: WLT.dom.currentListId(), listName: WLT.dom.currentListName(), lists: WLT.dom.myLists(), busy: busy() });
        return false;
      }
      if (msg.type === 'WLT_BACKUP') {
        if (busy()) { sendResponse({ ok: false, error: 'Şu an başka bir iş sürüyor' }); return false; }
        sendResponse({ ok: true });
        runBackup();
        return false;
      }
      if (msg.type === 'WLT_UNDO') {
        if (busy()) { sendResponse({ ok: false, error: 'Şu an başka bir iş sürüyor' }); return false; }
        WLT.store.getSettings().then((s) => {
          sendResponse({ ok: true });
          WLT.undo.start(msg.batchId, { dryRun: !!s.dryRun }).catch((e) => toast('Geri alma başlamadı: ' + ((e && e.message) || e)));
        }).catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
        return true;
      }
      return false;
    });
  }

  // ======================= başlangıç =========================================
  async function init() {
    try { settings = Object.assign(settings, await WLT.store.getSettings()); } catch (_) { /* varsayılanlar */ }
    try {
      WLT.store.onSettingsChanged((s) => {
        settings = Object.assign(settings, s);
        if (refs.dry) refs.dry.checked = !!settings.dryRun;
      });
    } catch (_) { /* yoksay */ }
    try { await U.waitFor(SEL.itemsContainer, { timeout: 15000 }); } catch (_) { dbg('ürün listesi bulunamadı'); }
    scan();
    if (document.querySelector(SEL.itemsContainer)) observe();
    // "Listelerim" menüsü geç gelebilir
    setTimeout(refreshTargets, 1500);
    await checkJob();
  }
  init();
})();
