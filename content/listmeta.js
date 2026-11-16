// Listelerim menüsü: her listenin altına "03.05.2026 • 8 ürün" özeti ve ▸ ile açılan önizleme.
// Veri: liste sayfaları aynı origin GET ile sonuna kadar okunur (sayfalar ve listeler arası
// randomDelay), sonuç chrome.storage.local'da liste başına saklanır (`wlt_lm_<id>`).
// - Liste sayfasında: açık liste her ziyarette yenilenir; diğerleri 30 dk'dan eskiyse.
// - Diğer Amazon sayfalarında (arka plan modu): sayfa boştayken, düşük öncelikle, tek sekmede
//   (kilit) eskimiş listeler sessizce yenilenir; hiçbir şey çizilmez.
// Taşıma/geri alma bitince kaynak ve hedef yenilenir. SİLME YOK, DIŞ İSTEK YOK, yalnız okuma.
(function () {
  'use strict';
  const WLT = (globalThis.WLT = globalThis.WLT || {});
  const U = () => WLT.util;
  const SEL = () => WLT.SEL;
  const dbg = (...a) => WLT.util && WLT.util.debug('[listmeta]', ...a);

  const KEY = 'wlt_listmeta';            // eski (tek nesne) biçim: yalnız okunur
  const PFX = 'wlt_lm_';                 // liste başına kayıt
  const INDEX_KEY = 'wlt_lmidx';         // [{id,name}] — arka plan modu hangi listeleri bilsin
  const BG_LOCK_KEY = 'wlt_lmbg';        // { owner, at } — aynı anda tek sekme
  const TTL_MS = 30 * 60 * 1000;         // 30 dk'dan eski özet yenilenir
  const BG = !location.pathname.startsWith('/hz/wishlist/');
  const BG_SKIP = /^\/(gp\/buy|checkout|ap\/|gp\/cart|cart|gp\/your-account\/order)/; // ödeme/giriş sayfalarında hiç çalışma
  const TAB_ID = Math.random().toString(36).slice(2);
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
    cache = {};
    try {
      const all = await chrome.storage.local.get(null);
      Object.assign(cache, all[KEY] || {});
      for (const [k, v] of Object.entries(all)) {
        if (!k.startsWith(PFX) || !v) continue;
        const id = k.slice(PFX.length);
        if (!cache[id] || (v.fetchedAt || 0) >= (cache[id].fetchedAt || 0)) cache[id] = v;
      }
    } catch (_) { /* yoksay */ }
  }
  // Yalnız değişen listeyi yaz: sekmeler birbirinin kaydını ezmesin.
  function save(id) {
    if (!id) return;
    try {
      if (cache[id]) chrome.storage.local.set({ [PFX + id]: cache[id] });
    } catch (_) { /* yoksay */ }
  }

  // Başka sekme (ör. arka plan modu) bir listeyi yeniledi → bu sekmede de göster.
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      for (const [k, ch] of Object.entries(changes)) {
        if (!k.startsWith(PFX) || !ch.newValue) continue;
        const id = k.slice(PFX.length);
        if (loading.has(id)) continue;
        if (cache[id] && (cache[id].fetchedAt || 0) > (ch.newValue.fetchedAt || 0)) continue;
        cache[id] = ch.newValue;
        if (!BG) {
          render(id);
          try { document.dispatchEvent(new CustomEvent('wlt:listmeta', { detail: { id } })); } catch (_) { /* yoksay */ }
        }
      }
    });
  } catch (_) { /* yoksay */ }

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
      const res = await fetch(url.href, { method: 'GET', credentials: 'same-origin', priority: BG ? 'low' : 'auto' });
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
          pv: it.price && Number.isFinite(it.price.value) ? it.price.value : null,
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
    // Fiyat geçmişi: okuma zaten yapıldı, ek istek yok.
    try { if (WLT.prices) await WLT.prices.record(items.map((i) => ({ asin: i.asin, title: i.title, value: i.pv }))); } catch (_) { /* yoksay */ }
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

  const ttl = () => { const m = WLT.prefs && WLT.prefs.get('refreshMin'); return Number.isFinite(m) && m > 0 ? m * 60 * 1000 : TTL_MS; };
  const isStale = (id) => !cache[id] || (!cache[id].error && cache[id].v !== CACHE_V) || Date.now() - (cache[id].fetchedAt || 0) > ttl();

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
        if (!first) await (BG ? U().randomDelay(2000, 4000) : U().randomDelay());
        first = false;
        if (BG && !(await bgHoldLock())) { queue.length = 0; break; }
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
          save(id);
          render(id);
          if (!BG) try { document.dispatchEvent(new CustomEvent('wlt:listmeta', { detail: { id } })); } catch (_) { /* yoksay */ }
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
    if (BG) return;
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
    // İsteğe bağlı liste etiketi (emoji/renk): özet satırının başında
    const oldChip = row.querySelector(':scope > .wlt-tag');
    const chip = WLT.tags ? WLT.tags.chip(id) : null;
    if (oldChip) oldChip.remove();
    if (chip) text.insertAdjacentElement('beforebegin', chip);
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
            meta ? h('span', { class: 'wlt-lm-item-meta', text: meta }) : null,
            (WLT.prices && it.asin) ? WLT.prices.badge(it.asin, it.pv) : null));
      });
      const scroller = h('div', { class: 'wlt-lm-scroll', tabindex: '0', 'aria-label': 'Liste önizlemesi' }, rows);
      scroller.style.maxHeight = (VISIBLE_ROWS * 50) + 'px';
      // Satır yükseklikleri farklı (1–2 satırlık başlık): ilk N satırın gerçek toplamı kadar göster.
      requestAnimationFrame(() => {
        const sum = rows.slice(0, VISIBLE_ROWS).reduce((t, r) => t + r.offsetHeight, 0);
        if (sum > 0) scroller.style.maxHeight = sum + 'px';
      });
      if (rows.length > VISIBLE_ROWS) {
        // Ok yok (Doğukan, 2026-11-15): tekerlek / kaydırma çubuğu; odaktayken ↑/↓ birer ürün.
        const range0 = () => {
          const top = scroller.scrollTop;
          let f = 0;
          rows.some((r, k) => { if (r.offsetTop + r.offsetHeight > top + 4) { f = k; return true; } return false; });
          return f;
        };
        const goTo = (k) => scroller.scrollTo({ top: rows[Math.max(0, Math.min(rows.length - 1, k))].offsetTop });
        scroller.addEventListener('keydown', (e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); goTo(range0() + 1); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); goTo(range0() - 1); }
        });
        scroller.classList.add('wlt-lm-scroll-more');
      }
      kids.push(scroller);
    }
    const refresh = h('button', { type: 'button', class: 'wlt-lm-refresh', text: loading.has(id) ? 'Yenileniyor…' : '↻ Yenile', disabled: loading.has(id) || undefined,
      onclick: (e) => { e.preventDefault(); e.stopPropagation(); enqueue(id, true); } });
    const open = h('a', { class: 'wlt-lm-open', href: '/hz/wishlist/ls/' + id, target: '_blank', rel: 'noopener', text: 'Listeyi aç ↗', title: 'Yeni sekmede aç' });
    const when = c && c.fetchedAt ? h('span', { class: 'wlt-lm-when', text: relTime(c.fetchedAt) }) : null;
    const tagBtn = WLT.tags ? h('button', { type: 'button', class: 'wlt-lm-refresh wlt-tag-open', text: '🏷 Etiket', title: 'Bu listeye emoji ya da renk ver (isteğe bağlı)',
      onclick: (e) => { e.preventDefault(); e.stopPropagation(); const l = WLT.dom.myLists().find((x) => x.id === id); WLT.tags.edit(id, l ? l.name : id, e.currentTarget); } }) : null;
    kids.push(h('div', { class: 'wlt-lm-foot' }, open, tagBtn, when, refresh));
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

  // Taşıma sırasında sayaçlar canlı: kaynak −1, hedef +1 (bitince gerçek okuma düzeltir).
  function bump(id, delta) {
    const c = id && cache[id];
    if (!c || c.error || !Number.isFinite(c.count)) return;
    c.count = Math.max(0, c.count + delta);
    render(id);
    const t = ensureUi(id)?.querySelector('.wlt-lm-text');
    if (t) { t.classList.remove('wlt-tick'); void t.offsetWidth; t.classList.add('wlt-tick'); }
    try { document.dispatchEvent(new CustomEvent('wlt:listmeta', { detail: { id } })); } catch (_) { /* yoksay */ }
  }
  document.addEventListener('wlt:tags', () => { if (!BG) renderAll(); });

  // Taşıma/geri alma bitince kaynak ve hedefin özetini yenile.
  let lastJob = null;
  document.addEventListener('wlt:job', (e) => {
    const d = e.detail || {};
    if (d.phase === 'start') lastJob = d.job || null;
    else if (d.phase === 'progress' && d.sub === 'item-done' && d.status === 'success' && !d.dryRun && lastJob && !lastJob.dryRun) {
      if (lastJob.source) bump(lastJob.source.id, -1);
      if (lastJob.target) bump(lastJob.target.id, +1);
    }
    else if (d.phase === 'end' && lastJob && !lastJob.dryRun) {
      for (const l of [lastJob.source, lastJob.target]) if (l && l.id) enqueue(l.id, true);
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

  // ---------------- arka plan modu (liste dışı Amazon sayfaları) ----------------
  // Tek sekme çalışsın: kilit 60 sn tazelenmezse başka sekme devralır.
  async function bgHoldLock() {
    try {
      const cur = (await chrome.storage.local.get(BG_LOCK_KEY))[BG_LOCK_KEY];
      if (cur && cur.owner !== TAB_ID && Date.now() - cur.at < 60000) return false;
      await chrome.storage.local.set({ [BG_LOCK_KEY]: { owner: TAB_ID, at: Date.now() } });
      return true;
    } catch (_) { return false; }
  }

  const whenIdle = () => new Promise((res) => {
    const go = () => (window.requestIdleCallback ? requestIdleCallback(() => res(), { timeout: 8000 }) : setTimeout(res, 1500));
    if (document.readyState === 'complete') setTimeout(go, 4000);
    else window.addEventListener('load', () => setTimeout(go, 4000), { once: true });
  });

  async function initBackground() {
    if (BG_SKIP.test(location.pathname)) return;
    if (WLT.prefs) { await WLT.prefs.whenReady(); if (!WLT.prefs.get('bgRefresh')) return; }
    await whenIdle();
    await load();
    let index = [];
    try { index = (await chrome.storage.local.get(INDEX_KEY))[INDEX_KEY] || []; } catch (_) { /* yoksay */ }
    const ids = index.map((l) => l.id).filter((id) => isStale(id));
    if (!ids.length) return;
    if (!(await bgHoldLock())) return;
    dbg('arka plan: eskimiş liste', ids.length);
    for (const id of ids) enqueue(id, false);
  }

  // ---------------- liste sayfası ----------------
  let forcedCurrent = false;
  function saveIndex() {
    const lists = WLT.dom.myLists();
    if (!lists.length) return;
    try { chrome.storage.local.set({ [INDEX_KEY]: lists }); } catch (_) { /* yoksay */ }
  }

  async function init() {
    if (BG) return initBackground();
    if (WLT.prefs) await WLT.prefs.whenReady();
    await load();
    for (const ms of [0, 1500, 4000]) {
      setTimeout(() => {
        if (!WLT.dom.myLists().length) return;
        watchNav();
        saveIndex();
        renderAll();
        // Açık liste her ziyarette yenilenir (önbellek ne kadar yeni olursa olsun).
        const current = WLT.dom.currentListId();
        if (!forcedCurrent && current) { forcedCurrent = true; if (!loading.has(current)) enqueue(current, true); }
        scheduleStale();
      }, ms);
    }
  }

  WLT.listmeta = { refresh: (id) => enqueue(id, true), cache: () => cache, isLoading: (id) => loading.has(id) };
  init();
})();
