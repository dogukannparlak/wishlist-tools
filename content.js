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
    const title = s.dryRun ? 'Önizleme bitti' : s.cancelled ? 'İşlem durduruldu' : s.aborted ? 'İşlem yarıda kesildi' : 'İş bitti';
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
    const here = s.source && WLT.dom.currentListId() === s.source.id;
    if (err.length && !s.dryRun && here && !busy()) {
      actions.append(
        h('button', {
          type: 'button', class: 'wlt-btn', text: 'Hatalıları tekrar dene',
          onclick: () => { panel.remove(); retryErrors(s); },
        })
      );
    }
    // Önizleme sonrası: aynı ürünler ve hedefle gerçek taşıma akışına (onay modalı + yedek kapısı) geç.
    if (s.dryRun && s.type !== 'undo' && ok.length && here && s.target && !busy()) {
      actions.append(
        h('button', {
          type: 'button', class: 'wlt-btn wlt-btn-primary', text: 'Şimdi gerçekten taşı',
          onclick: () => {
            const real = ok.map((i) => Object.assign({}, i, { status: 'pending', error: null }));
            panel.remove();
            moveFlow({ items: real, src: s.source, dst: s.target }, false);
          },
        })
      );
    }
    // Gerçek taşıma bittiyse sayfadan geri al (geri alma batch'lerinde gösterme).
    if (!s.dryRun && s.type !== 'undo' && ok.length && s.batchId && !busy()) {
      actions.append(
        h('button', {
          type: 'button', class: 'wlt-btn', text: '↩ Geri al',
          title: 'Bu taşımayı geri alır (önce onay sorarım)',
          onclick: () => {
            if (busy()) return;
            Promise.resolve(WLT.undo.start(s.batchId, { dryRun: false }))
              .catch((e) => toast('Geri alma başlamadı: ' + ((e && e.message) || e)));
          },
        })
      );
    }
    actions.append(h('button', { type: 'button', class: 'wlt-btn', text: 'Kapat', onclick: () => panel.remove() }));
    panel.append(actions);
    document.body.append(panel);
    refreshBanner();
  }

  WLT.ui = Object.assign(WLT.ui || {}, { confirm: confirmModal, toast, showResult });

  // ======================= durum =============================================
  const selected = new Set(); // itemId
  let anchorId = null;        // Shift aralığı için son tıklanan satır
  let backupRunning = false;
  let loadingAll = false;
  let settings = { debug: false, lastBackupAt: null, recentTargets: [] };
  let target = null;          // TEK kaynak: {id, name} | null (üst ve alt çubuk combobox'ları bunu gösterir)
  let defaultApplied = false;
  let undoBatch = null;
  let pendingQueue = null;    // startJob → 'start' olayı: satır rozetleri için
  let bar = null;
  let selbar = null;
  const refs = {};
  const busy = () => backupRunning || loadingAll || !!(WLT.mover && WLT.mover.isRunning());

  const rows = () => [...document.querySelectorAll(`${SEL.itemsContainer} ${SEL.itemRow}:not(.wlt-moved)`)];
  const allRowEls = () => [...document.querySelectorAll(`${SEL.itemsContainer} ${SEL.itemRow}`)];
  const currentName = () => WLT.dom.currentListName() || 'Bu liste';
  const isModalOpen = () => !!document.querySelector('.wlt-overlay');

  // ======================= onay kutuları =====================================
  function setSelected(li, on) {
    const id = li.dataset.itemid;
    if (!id) return;
    if (on) selected.add(id); else selected.delete(id);
    li.classList.toggle('wlt-selected', on);
    const cb = li.querySelector('.wlt-cb');
    if (cb) cb.checked = on;
  }

  // Tek satırı ya da (Shift ile) son tıklanandan bu satıra kadar olan görünür satırları aynı duruma getirir.
  function toggleRow(li, on, shift) {
    const id = li.dataset.itemid;
    if (shift && anchorId) {
      const vis = rows().filter((r) => r === li || r.getClientRects().length > 0);
      const a = vis.findIndex((r) => r.dataset.itemid === anchorId);
      const b = vis.indexOf(li);
      if (a >= 0 && b >= 0) {
        const lo = Math.min(a, b), hi = Math.max(a, b);
        for (let i = lo; i <= hi; i++) setSelected(vis[i], on);
        anchorId = id;
        updateCount();
        return;
      }
    }
    setSelected(li, on);
    anchorId = id;
    updateCount();
  }

  function clearSelection() {
    rows().forEach((li) => setSelected(li, false));
    selected.clear();
    anchorId = null;
    updateCount();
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
    const wrap = h('label', { class: 'wlt-cb-wrap', title: 'Taşımak için seç (Shift ile aralık seçilir)' }, cb);
    wrap.addEventListener('click', (e) => e.stopPropagation());
    cb.addEventListener('click', (e) => toggleRow(li, cb.checked, e.shiftKey));
    li.prepend(wrap);
    if (selected.has(li.dataset.itemid)) setSelected(li, true);
  }

  // Karta tıklayınca seç (etkileşimli öğeler ve metin seçimi hariç).
  const INTERACTIVE = 'a, button, input, select, textarea, label, [role=button], .a-button, .a-popover, [data-action]';
  document.addEventListener('mousedown', (e) => {
    // Shift+tıkta tarayıcının metin seçmesini engelle (aralık seçimi için).
    if (e.shiftKey && e.button === 0 && e.target instanceof Element && !e.target.closest(INTERACTIVE) &&
        e.target.closest(`${SEL.itemsContainer} ${SEL.itemRow}`)) e.preventDefault();
  });
  document.addEventListener('click', (e) => {
    if (!editMode) return;
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    const t = e.target;
    if (!(t instanceof Element) || busy() || isModalOpen()) return;
    const li = t.closest(`${SEL.itemsContainer} ${SEL.itemRow}`);
    if (!li || !li.dataset.wltCb || li.classList.contains('wlt-moved')) return;
    if (t.closest(INTERACTIVE)) return;
    const sel = window.getSelection && window.getSelection();
    if (sel && !sel.isCollapsed && String(sel).trim()) return;
    toggleRow(li, !selected.has(li.dataset.itemid), e.shiftKey);
  });

  function updateCount() {
    const present = new Set(rows().map((r) => r.dataset.itemid));
    for (const id of [...selected]) if (!present.has(id)) selected.delete(id);
    if (!refs.count) return;
    const b = busy();
    const key = selected.size + '/' + present.size;
    if (refs.count.dataset.k !== key) {
      refs.count.dataset.k = key;
      refs.count.replaceChildren(`${selected.size} seçili `, h('small', { text: `· ${present.size} ürün yüklü` }));
      refs.selCount.textContent = `✅ ${selected.size} seçili`;
    }
    const none = b || selected.size === 0;
    refs.move.disabled = none;
    refs.preview.disabled = none;
    refs.move2.disabled = none;
    refs.preview2.disabled = none;
    for (const k of ['all', 'clear', 'search', 'backup']) refs[k].disabled = b;
    refs.undo.disabled = b || !undoBatch;
    combos.forEach(comboSync);
    const showSel = editMode && selected.size > 0 && !b;
    selbar.hidden = !showSel;
    document.body.classList.toggle('wlt-has-selbar', showSel);
  }

  // ======================= hedef durumu + "son hedefler" =====================
  function targetLists() {
    const cur = WLT.dom.currentListId();
    return WLT.dom.myLists().filter((l) => l.id !== cur);
  }

  function recentList() {
    const r = settings && settings.recentTargets;
    return Array.isArray(r) ? r.filter((x) => x && typeof x.id === 'string' && typeof x.name === 'string') : [];
  }

  function setTarget(t) {
    target = t && t.id ? { id: t.id, name: t.name } : null;
    combos.forEach(comboSync);
  }

  function pushRecent(t) {
    if (!t || !t.id) return;
    const list = [{ id: t.id, name: t.name }].concat(recentList().filter((x) => x.id !== t.id)).slice(0, 3);
    settings.recentTargets = list;
    try {
      Promise.resolve(WLT.store.setSettings({ recentTargets: list })).catch((e) => dbg('recentTargets yazılamadı', e));
    } catch (e) { dbg('recentTargets yazılamadı', e); }
  }

  // Listelerim menüsünü yeniden oku: hedefi güncelle/temizle, açık combobox'ları yenile.
  function refreshTargets() {
    const lists = targetLists();
    if (lists.length) {
      if (target) {
        const hit = lists.find((l) => l.id === target.id);
        if (!hit) {
          const gone = target.name;
          setTarget(null);
          toast(`“${gone}” listesi artık yok, hedefi yeniden seçmen gerek.`);
        } else if (hit.name !== target.name) {
          setTarget(hit);
        }
      }
      if (!target && !defaultApplied) {
        defaultApplied = true;
        const def = recentList().map((r) => lists.find((l) => l.id === r.id)).find(Boolean);
        if (def) setTarget(def);
      }
    }
    combos.forEach((c) => { if (c.open) comboRender(c); });
  }

  // ======================= combobox (aranabilir hedef seçici) ================
  const combos = [];
  let comboSeq = 0;

  function makeCombo() {
    const uid = 'wlt-combo-' + ++comboSeq;
    const input = h('input', {
      type: 'text', class: 'wlt-input wlt-combo-input', role: 'combobox', autocomplete: 'off', spellcheck: 'false',
      'aria-label': 'Hedef liste', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': uid + '-list',
      placeholder: 'Hedef liste seç…',
    });
    const list = h('ul', { class: 'wlt-combo-list', id: uid + '-list', role: 'listbox', 'aria-label': 'Hedef listeler', hidden: true });
    const root = h('div', { class: 'wlt-combo' }, input, h('span', { class: 'wlt-combo-caret', 'aria-hidden': 'true', text: '▾' }), list);
    const c = { uid, root, input, list, open: false, typed: false, opts: [], active: -1 };
    combos.push(c);

    input.addEventListener('focus', () => { try { input.select(); } catch (_) { /* yoksay */ } });
    input.addEventListener('click', () => comboOpen(c));
    input.addEventListener('input', () => {
      c.typed = true;
      if (!c.open) comboOpen(c, true);
      else comboRender(c);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!c.open) { comboOpen(c); return; }
        if (!c.opts.length) return;
        const n = c.opts.length;
        comboActive(c, (c.active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n);
      } else if (e.key === 'Enter') {
        if (c.open) {
          e.preventDefault(); e.stopPropagation();
          if (c.opts[c.active]) comboChoose(c, c.opts[c.active].list);
        }
      } else if (e.key === 'Escape') {
        if (c.open) { e.preventDefault(); e.stopPropagation(); comboClose(c); }
      } else if (e.key === 'Tab') {
        comboClose(c);
      }
    });
    input.addEventListener('blur', () => comboClose(c));
    list.addEventListener('mousedown', (e) => e.preventDefault()); // odak input'ta kalsın
    list.addEventListener('click', (e) => {
      const li = e.target instanceof Element && e.target.closest('.wlt-combo-opt');
      if (!li) return;
      const o = c.opts.find((x) => x.el === li);
      if (o) comboChoose(c, o.list);
    });
    list.addEventListener('mousemove', (e) => {
      const li = e.target instanceof Element && e.target.closest('.wlt-combo-opt');
      const i = li ? c.opts.findIndex((x) => x.el === li) : -1;
      if (i >= 0 && i !== c.active) comboActive(c, i, true);
    });
    comboSync(c);
    return c;
  }

  function comboSync(c) {
    c.input.disabled = busy();
    if (c.open) return;
    c.input.value = target ? target.name : '';
    c.input.title = target ? target.name : '';
  }

  function comboActive(c, i, noScroll) {
    const prev = c.opts[c.active];
    if (prev) prev.el.classList.remove('wlt-active');
    c.active = c.opts.length ? Math.max(0, Math.min(i, c.opts.length - 1)) : -1;
    const o = c.opts[c.active];
    if (!o) { c.input.removeAttribute('aria-activedescendant'); return; }
    o.el.classList.add('wlt-active');
    c.input.setAttribute('aria-activedescendant', o.el.id);
    if (!noScroll) {
      const top = o.el.offsetTop, bot = top + o.el.offsetHeight;
      if (top < c.list.scrollTop) c.list.scrollTop = top;
      else if (bot > c.list.scrollTop + c.list.clientHeight) c.list.scrollTop = bot - c.list.clientHeight;
    }
  }

  function comboRender(c) {
    const lists = targetLists();
    const q = c.typed ? tr(c.input.value).trim() : '';
    const match = (l) => !q || tr(l.name).includes(q);
    const recent = recentList().map((r) => lists.find((l) => l.id === r.id)).filter(Boolean);
    const recentIds = new Set(recent.map((l) => l.id));
    const rec = recent.filter(match);
    const rest = lists.filter((l) => !recentIds.has(l.id) && match(l));
    c.list.replaceChildren();
    c.opts = [];
    const head = (t) => c.list.append(h('li', { class: 'wlt-combo-head', role: 'presentation', text: t }));
    const add = (l) => {
      const i = c.opts.length;
      const el = h('li', {
        class: 'wlt-combo-opt', role: 'option', id: `${c.uid}-opt-${i}`,
        'aria-selected': target && target.id === l.id ? 'true' : 'false', text: l.name,
      });
      c.opts.push({ el, list: l });
      c.list.append(el);
    };
    if (rec.length) { head('Son kullanılanlar'); rec.forEach(add); if (rest.length) head('Tüm listeler'); }
    rest.forEach(add);
    if (!c.opts.length) {
      c.list.append(h('li', { class: 'wlt-combo-empty', role: 'presentation', text: lists.length ? 'Eşleşen liste yok' : 'Liste bulunamadı' }));
    }
    c.active = -1;
    const si = c.typed ? -1 : c.opts.findIndex((o) => target && o.list.id === target.id);
    comboActive(c, si >= 0 ? si : 0);
    comboPosition(c);
  }

  // Liste position:fixed; görünür alanın içinde kalacak şekilde konumlanır (alt çubukta yukarı açılır).
  function comboPosition(c) {
    if (!c.open) return;
    const r = c.input.getBoundingClientRect();
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    const width = Math.min(Math.max(r.width, 260), vw - 16);
    const left = Math.max(8, Math.min(r.left, vw - width - 8));
    const below = vh - r.bottom - 12, above = r.top - 12;
    const up = below < 220 && above > below;
    // transform'lu bir ata (ör. alt çubuk translateX(-50%)) fixed konumun referansını değiştirir:
    // koordinatları o atanın kutusuna göre çevir, yoksa liste sağa kayar.
    let cb = null;
    for (let el = c.list.parentElement; el && el !== document.documentElement; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (cs.transform !== 'none' || cs.filter !== 'none' || cs.perspective !== 'none' || /transform|filter/.test(cs.willChange)) { cb = el.getBoundingClientRect(); break; }
    }
    const ox = cb ? cb.left : 0, oy = cb ? cb.top : 0, ob = cb ? cb.bottom : vh;
    const s = c.list.style;
    s.left = left - ox + 'px';
    s.width = width + 'px';
    s.maxHeight = Math.max(120, Math.min(320, up ? above : below)) + 'px';
    if (up) { s.top = 'auto'; s.bottom = ob - r.top + 4 + 'px'; } else { s.bottom = 'auto'; s.top = r.bottom + 4 - oy + 'px'; }
  }

  const comboReposition = () => combos.forEach(comboPosition);

  function comboOpen(c, keepTyped) {
    if (c.open || c.input.disabled) return;
    refreshTargets();
    c.open = true;
    if (!keepTyped) c.typed = false;
    c.list.hidden = false;
    c.input.setAttribute('aria-expanded', 'true');
    comboRender(c);
    if (combos.filter((x) => x.open).length === 1) {
      window.addEventListener('resize', comboReposition);
      window.addEventListener('scroll', comboReposition, true);
    }
  }

  function comboClose(c) {
    if (!c.open) return;
    c.open = false;
    c.typed = false;
    c.list.hidden = true;
    c.input.setAttribute('aria-expanded', 'false');
    c.input.removeAttribute('aria-activedescendant');
    comboSync(c);
    if (!combos.some((x) => x.open)) {
      window.removeEventListener('resize', comboReposition);
      window.removeEventListener('scroll', comboReposition, true);
    }
  }

  function comboChoose(c, l) {
    setTarget(l);
    comboClose(c);
    c.input.blur(); // kısayollar (Enter/P) tekrar çalışsın
  }

  document.addEventListener('mousedown', (e) => {
    combos.forEach((c) => { if (c.open && !c.root.contains(e.target)) comboClose(c); });
  }, true);

  // ======================= araç çubuğu =======================================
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

  const selectAllNow = () => withAllLoaded(() => { rows().forEach((li) => setSelected(li, true)); });

  const SHORTCUT_HINT = 'Kısayollar (sayfada yazı alanında değilken):\nA — tümünü seç\nEsc — seçimi temizle\n/ — başlık aramaya git\nP — önizle\nEnter — seçilenleri taşı (hedef seçiliyse)\nShift+tık — aralık seç';

  function buildToolbar() {
    refs.all = h('button', { type: 'button', class: 'wlt-btn', text: 'Tümünü seç', onclick: selectAllNow });
    refs.clear = h('button', { type: 'button', class: 'wlt-btn', text: 'Seçimi temizle', onclick: clearSelection });
    refs.count = h('span', { class: 'wlt-count' });
    refs.query = h('input', { type: 'search', class: 'wlt-input', placeholder: 'Başlıkta ara (örn. kablo)', 'aria-label': 'Başlıkta ara' });
    refs.search = h('button', { type: 'button', class: 'wlt-btn', text: 'Eşleşenleri seç', onclick: selectMatches });
    refs.query.addEventListener('keydown', (e) => { if (e.key === 'Enter') selectMatches(); });
    refs.hint = h('span', { class: 'wlt-hint', text: 'Kısayollar ⓘ', title: SHORTCUT_HINT, 'aria-label': 'Klavye kısayolları', tabindex: '0' });
    const combo = makeCombo();
    refs.preview = h('button', { type: 'button', class: 'wlt-btn', text: 'Önizle', title: 'Hiçbir şey taşımadan ne olacağını göster (P)', onclick: onPreviewClick });
    refs.move = h('button', { type: 'button', class: 'wlt-btn wlt-btn-primary', text: 'Seçilenleri taşı', onclick: onMoveClick });
    refs.undo = h('button', { type: 'button', class: 'wlt-btn', text: '↩ Son taşımayı geri al', disabled: true, onclick: onUndoLast });
    refs.backup = h('button', { type: 'button', class: 'wlt-btn', text: 'Tüm listeleri yedekle', onclick: () => runBackup() });
    refs.done = h('button', { type: 'button', class: 'wlt-btn wlt-btn-done', text: 'Bitti ✓', title: 'Toplu düzenlemeyi kapat (seçim temizlenir)', onclick: () => setEditMode(false) });

    bar = h('div', { class: 'wlt-toolbar', id: 'wlt-toolbar' },
      h('div', { class: 'wlt-row' }, refs.all, refs.clear, refs.count, h('span', { class: 'wlt-sep' }), refs.query, refs.search, refs.hint, h('span', { class: 'wlt-spacer' }), refs.done),
      h('div', { class: 'wlt-row' },
        h('div', { class: 'wlt-field' }, h('span', { text: 'Hedef:' }), combo.root),
        refs.preview, refs.move, refs.undo,
        h('span', { class: 'wlt-spacer' }), refs.backup)
    );

    // Alt sabit çubuk (≥1 seçiliyken): aynı hedef durumunu gösterir.
    const combo2 = makeCombo();
    refs.selCount = h('span', { class: 'wlt-selbar-count', text: '✅ 0 seçili' });
    refs.preview2 = h('button', { type: 'button', class: 'wlt-btn', text: 'Önizle', title: 'Hiçbir şey taşımadan ne olacağını göster (P)', onclick: onPreviewClick });
    refs.move2 = h('button', { type: 'button', class: 'wlt-btn wlt-btn-primary', text: 'Taşı →', onclick: onMoveClick });
    refs.clear2 = h('button', { type: 'button', class: 'wlt-btn wlt-btn-icon', text: '✕', title: 'Seçimi temizle (Esc)', 'aria-label': 'Seçimi temizle', onclick: clearSelection });
    selbar = h('div', { class: 'wlt-selbar', id: 'wlt-selbar', hidden: true },
      refs.selCount,
      h('div', { class: 'wlt-field' }, h('span', { text: 'Hedef' }), combo2.root),
      refs.preview2, refs.move2, refs.clear2);
    document.body.append(selbar);
    return bar;
  }

  // ======================= toplu düzenleme modu ==============================
  // Varsayılan kapalı: araç çubuğu, onay kutuları, alt çubuk ve kısayollar yalnız
  // "⋯ → Toplu düzenle" ile açılınca görünür. Rozetler, ilerleme, sonuç paneli ve
  // yarım iş bandı moddan bağımsız her zaman görünür.
  let editMode = false;
  let menuLi = null;

  function setEditMode(on) {
    on = !!on;
    if (on === editMode) return;
    if (!on && busy()) { toast('İş sürerken düzenleme kapatılamaz, bitmesini bekle.'); return; }
    editMode = on;
    document.body.classList.toggle('wlt-edit', on);
    if (!on) clearSelection();
    if (menuLi) menuLi.querySelector('a').textContent = on ? 'Toplu düzenlemeyi kapat' : 'Toplu düzenle (taşı / seç)';
    updateCount();
    if (on && bar) {
      try { bar.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (_) { /* yoksay */ }
      // Odağı araç çubuğuna al: ⋯ menüsü kapanınca odak Amazon düğmesinde kalıp kısayolları engellemesin.
      // Amazon ⋯ menüsünü kapatırken odağı ⋯ düğmesine geri verir (zamanlaması değişken):
      // birkaç kez kontrol et, odak oradaysa araç çubuğuna taşı.
      for (const ms of [60, 250, 500, 800]) setTimeout(() => {
        try {
          const ae = document.activeElement;
          if (ms === 60 || (ae && ae.closest && ae.closest(SEL.listOverflowTrigger)) || ae === document.body) {
            if (ae && ae !== document.body && ae.blur) ae.blur();
            bar.setAttribute('tabindex', '-1');
            bar.focus({ preventScroll: true });
          }
        } catch (_) { /* yoksay */ }
      }, ms);
    }
  }

  function closeAmazonPopover(fromEl) {
    const pop = fromEl && fromEl.closest('.a-popover');
    const btn = pop && pop.querySelector('[data-action="a-popover-close"]');
    try { if (btn) btn.click(); else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); } catch (_) { /* yoksay */ }
  }

  // "⋯" menüsüne kendi öğemizi ekle (Amazon menüyü yeniden çizerse tekrar eklenir).
  function injectMenuItem() {
    const menu = document.querySelector(SEL.listOverflowMenu);
    const ul = menu && menu.querySelector('ul');
    if (!ul) return false;
    if (menuLi && ul.contains(menuLi)) return true;
    document.getElementById('wlt-edit-fallback')?.remove();
    const a = h('a', { href: '#', class: 'a-link-normal', id: 'wlt-edit-toggle', role: 'menuitem',
      text: editMode ? 'Toplu düzenlemeyi kapat' : 'Toplu düzenle (taşı / seç)' });
    a.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setEditMode(!editMode);
      closeAmazonPopover(a);
    });
    menuLi = h('li', { class: 'a-align-top a-spacing-small wlt-menu-li' }, a);
    ul.append(menuLi);
    return true;
  }

  // Menü bulunamazsa yedek: "⋯" düğmesinin yanında küçük bir bağlantı.
  function ensureEntryPoint(allowFallback) {
    if (injectMenuItem()) { document.getElementById('wlt-edit-fallback')?.remove(); return; }
    if (!allowFallback) return;
    if (document.getElementById('wlt-edit-fallback')) return;
    const trig = document.querySelector(SEL.listOverflowTrigger);
    if (!trig || !trig.parentElement) return;
    const b = h('button', { type: 'button', class: 'wlt-btn wlt-btn-small', id: 'wlt-edit-fallback', text: 'Toplu düzenle',
      onclick: () => setEditMode(!editMode) });
    trig.parentElement.insertBefore(b, trig.nextSibling);
  }

  // "⋯" açılınca menü içeriği geç gelebilir → kısa gecikmelerle tekrar dene.
  document.addEventListener('click', (e) => {
    if (e.target instanceof Element && e.target.closest(SEL.listOverflowTrigger)) {
      for (const ms of [0, 80, 300, 800]) setTimeout(injectMenuItem, ms);
    }
  }, true);

  function mountToolbar() {
    const ul = document.querySelector(SEL.itemsContainer);
    if (!ul || !ul.parentElement) return false;
    if (!bar) buildToolbar();
    if (!bar.isConnected) ul.parentElement.insertBefore(bar, ul);
    if (selbar && !selbar.isConnected) document.body.append(selbar);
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

  // ---- "Son taşımayı geri al" ----
  let undoSeq = 0;
  async function refreshUndoBtn() {
    if (!refs.undo) return;
    const my = ++undoSeq;
    let b = null;
    try { b = await WLT.store.getLastUndoableBatch(); } catch (_) { /* yoksay */ }
    if (my !== undoSeq) return;
    undoBatch = b || null;
    refs.undo.title = b
      ? `“${b.source.name}” → “${b.target.name}” (${b.counts.success} ürün) taşımasını geri alır`
      : 'Geri alınacak bir taşıma yok';
    updateCount();
  }

  async function onUndoLast() {
    if (busy()) return;
    let b = null;
    try { b = await WLT.store.getLastUndoableBatch(); } catch (_) { /* yoksay */ }
    if (!b) { toast('Geri alınacak bir taşıma yok.'); refreshUndoBtn(); return; }
    try { await WLT.undo.start(b.batchId, { dryRun: false }); }
    catch (e) { toast('Geri alma başlamadı: ' + ((e && e.message) || e)); }
    refreshUndoBtn();
  }

  // ======================= satır rozetleri ===================================
  const BADGES = {
    queued: ['⏳ sırada', 'wlt-b-queue'],
    moving: ['🔄 taşınıyor', 'wlt-b-moving'],
    done: ['✅ taşındı', 'wlt-b-ok'],
    error: ['❌ hata', 'wlt-b-err'],
    skipped: ['⏭ atlandı', 'wlt-b-skip'],
    preview: ['👁 taşınacak', 'wlt-b-preview'],
  };
  const badges = new Map(); // itemId -> {kind, title}

  function rowOfItem(item) {
    if (!item) return null;
    if (item.itemId) {
      const li = document.querySelector(`${SEL.itemRow}[data-itemid="${item.itemId}"]`);
      if (li) return li;
    }
    if (item.asin) return allRowEls().find((r) => WLT.dom.asinOf(r).asin === item.asin) || null;
    return null;
  }

  function paintBadge(li) {
    const b = badges.get(li.dataset.itemid);
    let el = li.querySelector(':scope > .wlt-badge');
    if (!b) { if (el) el.remove(); return; }
    if (!el) { el = h('span', { class: 'wlt-badge' }); li.append(el); }
    const def = BADGES[b.kind];
    el.className = 'wlt-badge ' + def[1];
    el.textContent = def[0];
    if (b.title) el.setAttribute('title', b.title); else el.removeAttribute('title');
  }

  function setBadge(item, kind, title) {
    const li = rowOfItem(item);
    if (!li) return;
    badges.set(li.dataset.itemid, { kind, title: title || '' });
    paintBadge(li);
  }

  function clearBadges() {
    badges.clear();
    document.querySelectorAll('.wlt-badge').forEach((n) => n.remove());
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
      clearBadges();
      if (pendingQueue) {
        for (const it of pendingQueue) if (it.status === 'pending') setBadge(it, 'queued');
        pendingQueue = null;
      }
      progress(j.dryRun ? 'Önizleme başlıyor…' : 'Hadi başlayalım…', 0, true);
    } else if (d.phase === 'progress') {
      const verb = d.dryRun ? 'Önizleme' : d.type === 'undo' ? 'Geri taşınıyor' : 'Taşınıyor';
      const n = d.sub === 'item-done' ? d.done : Math.min(d.done + 1, d.total);
      const t = (d.item && (d.item.title || d.item.asin)) || '';
      progress(`${verb}: ${n}/${d.total} — ${t}`, d.total ? (d.done / d.total) * 100 : 0, true);
      if (d.sub === 'item-start') {
        setBadge(d.item, d.dryRun ? 'queued' : 'moving');
      } else if (d.sub === 'item-done') {
        if (d.status === 'success') setBadge(d.item, d.dryRun ? 'preview' : 'done');
        else if (d.status === 'error') setBadge(d.item, 'error', (d.item && d.item.error) || '');
        else setBadge(d.item, 'skipped', (d.item && d.item.error) || '');
        if (!d.dryRun && d.status === 'success' && d.item && d.item.itemId) markMoved(d.item.itemId);
      }
    } else if (d.phase === 'end') {
      progressHide();
      refreshUndoBtn();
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
    pendingQueue = job.items;
    try {
      summary = await WLT.mover.runJob(job);
    } catch (e) {
      pendingQueue = null;
      toast('Bir şeyler ters gitti, ama kaldığın yerden devam edebilirsin. (' + ((e && e.message) || e) + ')');
      await refreshBanner();
      return null;
    }
    pendingQueue = null;
    updateCount();
    if (summary && !summary.dryRun && summary.type !== 'undo' && summary.success > 0) pushRecent(summary.target);
    showResult(summary);
    refreshUndoBtn();
    return summary;
  }

  // Seçili satırlardan {items, src, dst}; eksik varsa toast + null.
  function gatherSelection() {
    const lis = rows().filter((li) => selected.has(li.dataset.itemid));
    if (!lis.length) { toast('Önce taşınacak ürünleri seç.'); return null; }
    if (!target) { toast('Hedef listeyi seçmeyi unutma.'); return null; }
    const src = { id: WLT.dom.currentListId(), name: currentName() };
    const dst = targetLists().find((l) => l.id === target.id);
    if (!src.id || !dst) { toast('Liste bilgisi okunamadı, sayfayı yenileyip tekrar dene.'); return null; }
    const items = lis.map((li) => {
      const it = WLT.dom.readItem(li);
      return { itemId: it.itemId, asin: it.asin, itemExternalId: it.itemExternalId, title: it.title, status: 'pending', error: null };
    });
    return { items, src, dst: { id: dst.id, name: dst.name } };
  }

  // Ortak akış: dry=true → Önizle (onaysız, hiçbir şey taşınmaz); dry=false → onay modalı + yedek kapısı + gerçek taşıma.
  async function moveFlow(g, dry) {
    if (busy()) return;
    const { items, src, dst } = g;
    if (!dry && (await WLT.store.getJob())) {
      toast('Yarım kalan bir iş var. Önce onu bitir ya da vazgeç.');
      refreshBanner();
      return;
    }
    if (!dry) {
      const preview = items.slice(0, 5).map((i) => '• ' + (i.title || i.asin || i.itemId)).join('\n') +
        (items.length > 5 ? `\n…ve ${items.length - 5} ürün daha` : '');
      const body = `${items.length} ürün, “${src.name}” listesinden “${dst.name}” listesine taşınacak.\n\n${preview}\n\n` +
        'Ürünler tek tek, aralarda kısa beklemeyle taşınır. Sayfayı kapatırsan kaldığın yerden devam edebilirsin.';
      const c = await confirmModal({
        title: 'Hadi taşıyalım mı?',
        body,
        buttons: [{ id: 'go', label: 'Hadi taşıyalım', primary: true }, { id: 'cancel', label: 'Vazgeç' }],
      });
      if (c !== 'go') return;
      if (!(await backupGate())) return;
    }
    await startJob({
      batchId: U.uuid(), type: 'move', undoOf: null, dryRun: !!dry,
      source: src, target: { id: dst.id, name: dst.name }, createdAt: U.nowIso(), items,
    });
  }

  async function onMoveClick() {
    if (busy()) return;
    const g = gatherSelection();
    if (g) await moveFlow(g, false);
  }

  async function onPreviewClick() {
    if (busy()) return;
    const g = gatherSelection();
    if (g) await moveFlow(g, true);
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
    if (badges.size) allRowEls().forEach(paintBadge);
    updateCount();
    if (!menuRoot || !menuRoot.isConnected) attachMenuObserver();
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

  // ---- Listelerim menüsü: değişirse hedef seçiciyi yenile ----
  let menuRoot = null;
  let menuObs = null;
  let menuTimer = null;
  let menuSig = '';
  let menuPoll = null;
  const listsSig = () => WLT.dom.myLists().map((l) => l.id + '\t' + l.name).join('\n');

  function menuCheck() {
    menuTimer = null;
    const sig = listsSig();
    if (sig === menuSig) return;
    menuSig = sig;
    refreshTargets();
  }
  function queueMenuCheck() {
    if (menuTimer) return;
    menuTimer = setTimeout(menuCheck, 300);
  }
  function attachMenuObserver() {
    const links = [...document.querySelectorAll(SEL.myListLinks)];
    if (!links.length) return;
    let root = links[0].parentElement;
    while (root && !links.every((l) => root.contains(l))) root = root.parentElement;
    if (menuObs) { menuObs.disconnect(); menuObs = null; }
    if (menuPoll) { clearInterval(menuPoll); menuPoll = null; }
    menuRoot = root || null;
    // Ortak kapsayıcı sayfanın tamamıysa gözlemci pahalı olur: seyrek yoklama yap.
    if (!root || root === document.body || root === document.documentElement) {
      menuRoot = document.body;
      menuPoll = setInterval(queueMenuCheck, 5000);
      return;
    }
    menuObs = new MutationObserver(queueMenuCheck);
    menuObs.observe(root, { childList: true, subtree: true, characterData: true });
  }
  function onWake() {
    if (document.visibilityState === 'hidden') return;
    attachMenuObserver();
    queueMenuCheck();
    refreshUndoBtn();
  }
  document.addEventListener('visibilitychange', onWake);
  window.addEventListener('focus', onWake);

  // ======================= klavye kısayolları ================================
  function isEditable(el) {
    if (!el || el === document.body) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (tag === 'INPUT') return !(el.classList && el.classList.contains('wlt-cb')) && !['checkbox', 'radio', 'button', 'submit'].includes(el.type);
    return false;
  }

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (isModalOpen()) return;
    const ae = document.activeElement;
    if (isEditable(ae) || isEditable(e.target)) return;
    // Amazon'un kendi kısayollarıyla çakışmasın: yalnız odak body'de ya da bizim çubuklardayken.
    const inOurs = ae && ((bar && bar.contains(ae)) || (selbar && selbar.contains(ae)) || (ae.classList && ae.classList.contains('wlt-cb')) ||
      // ⋯ menüsü kapandıktan sonra odak Amazon'un ⋯ düğmesinde kalabilir: nötr say.
      !!(ae.closest && ae.closest(SEL.listOverflowTrigger)));
    if (!bar || !editMode) return;
    // Esc zararsız: yazı alanı dışında her yerde çalışır (ör. odak Amazon'un ⋯ düğmesinde kalmışsa).
    if (e.key !== 'Escape' && !(ae === document.body || ae === document.documentElement || !ae || inOurs)) return;
    const k = e.key;
    if (k === 'a' || k === 'A') {
      if (busy()) return;
      e.preventDefault();
      selectAllNow();
    } else if (k === 'Escape') {
      // Açık bir Amazon açılır penceresi varsa Esc onundur.
      if ([...document.querySelectorAll('.a-popover')].some((p) => p.offsetParent && p.getAttribute('aria-hidden') !== 'true')) return;
      if (selected.size) { e.preventDefault(); clearSelection(); }
      else if (!busy()) { e.preventDefault(); setEditMode(false); }
    } else if (k === '/') {
      if (refs.query) { e.preventDefault(); refs.query.focus(); }
    } else if (k === 'p' || k === 'P') {
      if (busy() || !selected.size) return;
      e.preventDefault();
      onPreviewClick();
    } else if (k === 'Enter') {
      if (ae && (ae.tagName === 'BUTTON' || ae.tagName === 'A')) return; // butonun kendi Enter'ı çalışsın
      if (busy() || !selected.size || !target) return;
      e.preventDefault();
      onMoveClick();
    }
  });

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
        sendResponse({ ok: true });
        Promise.resolve(WLT.undo.start(msg.batchId, { dryRun: false }))
          .catch((e) => toast('Geri alma başlamadı: ' + ((e && e.message) || e)));
        return false;
      }
      return false;
    });
  }

  // ======================= başlangıç =========================================
  async function init() {
    try { const mf = chrome.runtime.getManifest(); document.documentElement.dataset.wltVersion = mf.version_name || mf.version; } catch (_) { /* yoksay */ }
    try { settings = Object.assign(settings, await WLT.store.getSettings()); } catch (_) { /* varsayılanlar */ }
    try {
      WLT.store.onSettingsChanged((s) => {
        settings = Object.assign(settings, s);
        combos.forEach((c) => { if (c.open) comboRender(c); });
      });
    } catch (_) { /* yoksay */ }
    try { await U.waitFor(SEL.itemsContainer, { timeout: 15000 }); } catch (_) { dbg('ürün listesi bulunamadı'); }
    scan();
    if (document.querySelector(SEL.itemsContainer)) observe();
    // "Listelerim" menüsü geç gelebilir
    menuSig = listsSig();
    refreshTargets();
    for (const ms of [1500, 4000, 9000]) setTimeout(() => { attachMenuObserver(); menuCheck(); }, ms);
    ensureEntryPoint(false);
    for (const ms of [1000, 3000]) setTimeout(() => ensureEntryPoint(false), ms);
    setTimeout(() => ensureEntryPoint(true), 8000);
    refreshUndoBtn();
    await checkJob();
  }
  init();
})();
