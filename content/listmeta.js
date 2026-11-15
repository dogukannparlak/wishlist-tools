// Listelerim menüsü: her listenin altına "03.05.2026 • 8 ürün" özeti ve ▸ ile açılan önizleme.
// Veri: liste sayfaları aynı origin GET ile sonuna kadar okunur (sayfalar ve listeler arası
// randomDelay), sonuç chrome.storage.local'da 6 saat önbelleklenir. Taşıma/geri alma bitince
// kaynak ve hedef listenin özeti yenilenir. SİLME YOK, DIŞ İSTEK YOK, yalnız okuma.
(function () {
  'use strict';
  const WLT = (globalThis.WLT = globalThis.WLT || {});
  const U = () => WLT.util;
  const SEL = () => WLT.SEL;
  const dbg = (...a) => WLT.util && WLT.util.debug('[listmeta]', ...a);

  const KEY = 'wlt_listmeta';
  const TTL_MS = 6 * 60 * 60 * 1000;
  const PREVIEW_MAX = 500;   // önizlemede saklanan en fazla ürün
  const VISIBLE_ROWS = 5;    // panelde aynı anda görünen satır
  const CACHE_V = 2;         // önbellek biçimi (v1: yalnız ilk 8 ürün)
  const IMG_RE = /^https:\/\/[a-z0-9.-]*media-amazon\.com\//i;

  let cache = {};          // listId -> { count, complete, lastIso, preview, more, fetchedAt } | { error, fetchedAt }
  const loading = new Set();
  const queue = [];        // listId sırası (öncelikli olanlar başa)
  let pumping = false;

  // ---------------- depolama ----------------
  async function load() {
    try { cache = (await chrome.storage.local.get(KEY))[KEY] || {}; } catch (_) { cache = {}; }
  }
  let saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { try { chrome.storage.local.set({ [KEY]: cache }); } catch (_) { /* yoksay */ } }, 200);
  }

  // ---------------- veri ----------------
  function fmtDate(iso) {
    if (!iso) return null;
    const [y, m, d] = iso.split('-');
    return `${d}.${m}.${y}`;
  }

  async function fetchSummary(id) {
    let path = '/hz/wishlist/ls/' + encodeURIComponent(id);
    const seen = new Map();
    let complete = false;
    for (let page = 0; page < 200 && path; page++) {
      if (page) await U().randomDelay();
      const url = new URL(path, location.origin);
      if (url.origin !== location.origin) break;
      const res = await fetch(url.href, { method: 'GET', credentials: 'same-origin' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
      doc.querySelectorAll(SEL().itemRow).forEach((li) => {
        const it = WLT.dom.readItem(li, doc);
        if (!it.itemId || seen.has(it.itemId)) return;
        const imgEl = li.querySelector('img');
        const src = imgEl && imgEl.getAttribute('src');
        seen.set(it.itemId, {
          title: it.title || it.asin || 'Ürün',
          asin: it.asin,
          url: it.url,
          price: it.price && it.price.display,
          iso: U().parseTrDate(it.addedDateRaw || ''),
          img: src && IMG_RE.test(src) ? src : null,
        });
      });
      if (doc.querySelector(SEL().endOfListMarker) || doc.querySelector(SEL().emptyListSection)) { complete = true; break; }
      const next = doc.querySelector(SEL().showMoreUrlInput)?.value;
      if (!next || next === path) break;
      path = next;
    }
    const items = [...seen.values()];
    const dates = items.map((i) => i.iso).filter(Boolean).sort();
    const byDate = items.slice().sort((a, b) => (b.iso || '').localeCompare(a.iso || ''));
    return {
      count: items.length,
      complete,
      lastIso: dates.length ? dates[dates.length - 1] : null,
      preview: byDate.slice(0, PREVIEW_MAX),
      v: CACHE_V,
      fetchedAt: Date.now(),
    };
  }

  const isStale = (id) => !cache[id] || (!cache[id].error && cache[id].v !== CACHE_V) || Date.now() - (cache[id].fetchedAt || 0) > TTL_MS;

  function enqueue(id, priority) {
    const i = queue.indexOf(id);
    if (i >= 0) queue.splice(i, 1);
    if (priority) queue.unshift(id); else queue.push(id);
    pump();
  }

  async function pump() {
    if (pumping) return;
    pumping = true;
    try {
      let first = true;
      while (queue.length) {
        // Taşıma/yedek sürerken Amazon'u yormayalım: bekle.
        while (WLT.mover && WLT.mover.isRunning && WLT.mover.isRunning()) await U().sleep(1500);
        const id = queue.shift();
        if (!first) await U().randomDelay();
        first = false;
        loading.add(id);
        render(id);
        try {
          cache[id] = await fetchSummary(id);
          dbg('özet', id, cache[id].count);
        } catch (e) {
          cache[id] = { error: String((e && e.message) || e), fetchedAt: Date.now() };
          dbg('hata', id, cache[id].error);
        } finally {
          loading.delete(id);
          save();
          render(id);
        }
      }
    } finally {
      pumping = false;
    }
  }

  // ---------------- arayüz ----------------
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'text') el.textContent = v;
      else if (k === 'class') el.className = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null) el.append(c);
    return el;
  }

  function relTime(ms) {
    const s = Math.round((Date.now() - ms) / 1000);
    if (s < 60) return 'az önce';
    if (s < 3600) return Math.floor(s / 60) + ' dk önce';
    if (s < 86400) return Math.floor(s / 3600) + ' saat önce';
    return Math.floor(s / 86400) + ' gün önce';
  }

  const linkOf = (id) => document.getElementById(SEL().myListLinkIdPrefix + id);

  function ensureUi(id) {
    const a = linkOf(id);
    if (!a || !a.parentElement) return null;
    let row = a.parentElement.querySelector(`:scope > .wlt-lm[data-id="${CSS.escape(id)}"]`);
    if (row) return row;
    const toggle = h('button', { type: 'button', class: 'wlt-lm-toggle', 'aria-expanded': 'false', title: 'Listeyi önizle', 'aria-label': 'Listeyi önizle', text: '▸' });
    const text = h('span', { class: 'wlt-lm-text', text: '…' });
    row = h('div', { class: 'wlt-lm', 'data-id': id }, toggle, text);
    const panel = h('div', { class: 'wlt-lm-panel', 'data-id': id, hidden: true });
    toggle.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(open));
      toggle.textContent = open ? '▾' : '▸';
      panel.hidden = !open;
      if (open && (isStale(id) || !cache[id] || cache[id].error) && !loading.has(id)) enqueue(id, true);
      render(id);
    });
    a.insertAdjacentElement('afterend', row);
    row.insertAdjacentElement('afterend', panel);
    return row;
  }

  function render(id) {
    const row = ensureUi(id);
    if (!row) return;
    const text = row.querySelector('.wlt-lm-text');
    const panel = row.nextElementSibling && row.nextElementSibling.classList.contains('wlt-lm-panel') ? row.nextElementSibling : null;
    const c = cache[id];
    const busy = loading.has(id);
    let label;
    if (!c) label = busy ? 'okunuyor…' : '…';
    else if (c.error) label = 'okunamadı';
    else if (!c.count) label = 'Boş liste';
    else {
      const date = fmtDate(c.lastIso);
      label = `${date ? date + ' • ' : ''}${c.count}${c.complete ? '' : '+'} ürün`;
    }
    if (text.textContent !== label) text.textContent = label;
    text.title = c && c.fetchedAt ? `Son eklenme tarihi ve ürün sayısı · güncellendi: ${relTime(c.fetchedAt)}${busy ? ' (yenileniyor)' : ''}` : '';
    row.classList.toggle('wlt-lm-busy', busy);
    if (panel && !panel.hidden) renderPanel(id, panel);
  }

  function renderPanel(id, panel) {
    const c = cache[id];
    const kids = [];
    if (!c || (loading.has(id) && !c.preview)) kids.push(h('div', { class: 'wlt-lm-empty', text: 'Liste okunuyor…' }));
    else if (c.error) kids.push(h('div', { class: 'wlt-lm-empty', text: 'Liste okunamadı (' + c.error + ').' }));
    else if (!c.count) kids.push(h('div', { class: 'wlt-lm-empty', text: 'Bu liste boş 🍃' }));
    else {
      const rows = (c.preview || []).map((it) => {
        const meta = [it.iso ? fmtDate(it.iso) : null, it.price].filter(Boolean).join(' · ');
        return h('a', { class: 'wlt-lm-item', href: it.url || ('/hz/wishlist/ls/' + id), title: it.title },
          it.img ? h('img', { src: it.img, alt: '', loading: 'lazy', width: '36', height: '36' }) : h('span', { class: 'wlt-lm-noimg', text: '🛒' }),
          h('span', { class: 'wlt-lm-item-body' },
            h('span', { class: 'wlt-lm-item-title', text: it.title }),
            meta ? h('span', { class: 'wlt-lm-item-meta', text: meta }) : null));
      });
      const scroller = h('div', { class: 'wlt-lm-scroll', tabindex: '0', 'aria-label': 'Liste önizlemesi' }, rows);
      scroller.style.maxHeight = (VISIBLE_ROWS * 50) + 'px';
      // Satır yükseklikleri farklı (1–2 satırlık başlık): ilk N satırın gerçek toplamı kadar göster.
      requestAnimationFrame(() => {
        const sum = rows.slice(0, VISIBLE_ROWS).reduce((t, r) => t + r.offsetHeight, 0);
        if (sum > 0) scroller.style.maxHeight = sum + 'px';
      });
      if (rows.length > VISIBLE_ROWS) {
        const up = h('button', { type: 'button', class: 'wlt-lm-arrow', text: '▲', title: 'Yukarı kaydır', 'aria-label': 'Yukarı kaydır' });
        const down = h('button', { type: 'button', class: 'wlt-lm-arrow', text: '▼', title: 'Aşağı kaydır', 'aria-label': 'Aşağı kaydır' });
        const pos = h('span', { class: 'wlt-lm-pos' });
        // Satır yükseklikleri farklı: görünür aralığı gerçek satır konumlarından hesapla.
        const range = () => {
          const top = scroller.scrollTop, bot = top + scroller.clientHeight;
          let f = -1, l = -1;
          rows.forEach((r, k) => {
            const t = r.offsetTop, b = t + r.offsetHeight;
            if (b > top + 4 && t < bot - 4) { if (f < 0) f = k; l = k; }
          });
          return [Math.max(0, f), Math.max(0, l)];
        };
        const goTo = (k, smooth) => scroller.scrollTo({ top: rows[Math.max(0, Math.min(rows.length - 1, k))].offsetTop, behavior: smooth ? 'smooth' : 'auto' });
        const step = (dir) => (e) => {
          e.preventDefault(); e.stopPropagation();
          const [f, l] = range();
          const page = Math.max(1, l - f);
          goTo(dir > 0 ? f + page : f - page, true);
        };
        up.addEventListener('click', step(-1));
        down.addEventListener('click', step(1));
        const sync = () => {
          const top = scroller.scrollTop;
          up.disabled = top <= 1;
          down.disabled = top + scroller.clientHeight >= scroller.scrollHeight - 1;
          const [f, l] = range();
          pos.textContent = `${f + 1}–${l + 1} / ${rows.length}`;
        };
        scroller.addEventListener('scroll', sync, { passive: true });
        scroller.addEventListener('keydown', (e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); goTo(range()[0] + 1); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); goTo(range()[0] - 1); }
        });
        kids.push(h('div', { class: 'wlt-lm-nav' }, up, pos, down));
        kids.push(scroller);
        requestAnimationFrame(() => requestAnimationFrame(sync));
      } else kids.push(scroller);
    }
    const refresh = h('button', { type: 'button', class: 'wlt-lm-refresh', text: loading.has(id) ? 'Yenileniyor…' : '↻ Yenile', disabled: loading.has(id) || undefined,
      onclick: (e) => { e.preventDefault(); e.stopPropagation(); enqueue(id, true); } });
    const open = h('a', { class: 'wlt-lm-open', href: '/hz/wishlist/ls/' + id, text: 'Listeyi aç →' });
    const when = c && c.fetchedAt ? h('span', { class: 'wlt-lm-when', text: relTime(c.fetchedAt) }) : null;
    kids.push(h('div', { class: 'wlt-lm-foot' }, open, when, refresh));
    panel.replaceChildren(...kids);
  }

  function renderAll() {
    for (const l of WLT.dom.myLists()) render(l.id);
  }

  function scheduleStale() {
    const current = WLT.dom.currentListId();
    const ids = WLT.dom.myLists().map((l) => l.id);
    // Açık liste önce, sonra menü sırası.
    ids.sort((a, b) => (a === current ? -1 : b === current ? 1 : 0));
    for (const id of ids) if (isStale(id) && !queue.includes(id) && !loading.has(id)) enqueue(id, false);
  }

  // Taşıma/geri alma bitince kaynak ve hedefin özetini yenile.
  let lastJob = null;
  document.addEventListener('wlt:job', (e) => {
    const d = e.detail || {};
    if (d.phase === 'start') lastJob = d.job || null;
    else if (d.phase === 'end' && lastJob && !lastJob.dryRun) {
      for (const l of [lastJob.source, lastJob.target]) if (l && l.id) { delete cache[l.id]; enqueue(l.id, true); }
      save();
      lastJob = null;
    }
  });

  // Amazon menüyü yeniden çizerse satırlarımızı tekrar ekle.
  let renderTimer = null;
  function watchNav() {
    const nav = document.querySelector('#your-lists-nav') || document.querySelector(SEL().myListLinks)?.closest('div');
    if (!nav || nav.dataset.wltLmObs) return !!nav;
    nav.dataset.wltLmObs = '1';
    new MutationObserver((muts) => {
      const ours = (n) => n && n.nodeType === 1 && (String(n.className || '').startsWith('wlt-lm') || (n.closest && n.closest('.wlt-lm, .wlt-lm-panel')));
      // Kendi satırlarımızdaki değişiklikler döngü yaratmasın.
      if (muts.every((m) => ours(m.target) || [...m.addedNodes, ...m.removedNodes].every(ours))) return;
      clearTimeout(renderTimer);
      renderTimer = setTimeout(() => { renderAll(); scheduleStale(); }, 300);
    }).observe(nav, { childList: true, subtree: true });
    return true;
  }

  async function init() {
    await load();
    for (const ms of [0, 1500, 4000]) {
      setTimeout(() => {
        if (!WLT.dom.myLists().length) return;
        watchNav();
        renderAll();
        scheduleStale();
      }, ms);
    }
  }

  WLT.listmeta = { refresh: (id) => enqueue(id, true), cache: () => cache };
  init();
})();
