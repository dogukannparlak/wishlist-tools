// "Tüm listelerim" sekmesi: Amazon'un "Listelerim | Diğer Listeler" sekmelerinin yanına eklenir.
// Açılınca Amazon'un içerik kutusu gizlenir, yerine tüm listelerin kart ızgarası gösterilir
// (kapak görselleri, ad, son eklenme tarihi • ürün sayısı, arama, sıralama).
// Veri: content/listmeta.js önbelleği (ek istek yok; eksik listeler onun kuyruğuyla okunur).
(function () {
  'use strict';
  const WLT = (globalThis.WLT = globalThis.WLT || {});
  const HASH = '#wlt-all';
  const SORT_KEY = 'wlt_allgrid_sort';

  let tabLi = null;
  let pane = null;
  let gridEl = null;
  let summaryEl = null;
  let query = '';
  let sort = 'menu';
  try { sort = localStorage.getItem(SORT_KEY) || 'menu'; } catch (_) { /* yoksay */ }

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
  const fmtDate = (iso) => { if (!iso) return null; const [y, m, d] = iso.split('-'); return `${d}.${m}.${y}`; };
  const norm = (s) => String(s || '').toLocaleLowerCase('tr');

  const tabsUl = () => document.querySelector('#wishlist-page > ul.a-tabs');
  const amazonContent = () => document.querySelector('#wishlist-page > .a-tab-content');

  function lists() {
    const cache = (WLT.listmeta && WLT.listmeta.cache()) || {};
    return WLT.dom.myLists().map((l, idx) => ({ ...l, idx, c: cache[l.id] || null }));
  }

  // ---------------- kart ----------------
  function cover(c) {
    const imgs = (c && c.preview ? c.preview : []).map((i) => i.img).filter(Boolean).slice(0, 4);
    const box = h('div', { class: 'wlt-ag-cover wlt-ag-n' + imgs.length });
    if (!imgs.length) box.append(h('span', { class: 'wlt-ag-empty', text: c && c.count === 0 ? '🗂' : '🛒' }));
    for (const src of imgs) box.append(h('img', { src, alt: '', loading: 'lazy' }));
    return box;
  }

  function closeMenus(except) {
    document.querySelectorAll('.wlt-ag-menu').forEach((m) => { if (m !== except) m.hidden = true; });
  }

  function card(l) {
    const c = l.c;
    const loading = WLT.listmeta && WLT.listmeta.isLoading && WLT.listmeta.isLoading(l.id);
    let meta;
    if (!c) meta = loading ? 'okunuyor…' : 'sırada…';
    else if (c.error) meta = 'okunamadı';
    else if (!c.count) meta = 'Boş liste';
    else meta = `${fmtDate(c.lastIso) ? fmtDate(c.lastIso) + ' • ' : ''}${c.count}${c.complete ? '' : '+'} ürün`;

    const url = '/hz/wishlist/ls/' + encodeURIComponent(l.id);
    const menu = h('div', { class: 'wlt-ag-menu', role: 'menu', hidden: true },
      h('a', { href: url, role: 'menuitem', text: 'Listeyi aç' }),
      h('a', { href: url, target: '_blank', rel: 'noopener', role: 'menuitem', text: 'Yeni sekmede aç ↗' }),
      WLT.tags ? h('button', { type: 'button', role: 'menuitem', class: 'wlt-tag-open', text: '🏷 Etiket (emoji / renk)…',
        onclick: (e) => { e.preventDefault(); e.stopPropagation(); menu.hidden = true; WLT.tags.edit(l.id, l.name, dots); } }) : null,
      h('button', { type: 'button', role: 'menuitem', text: '↻ Yenile',
        onclick: (e) => { e.preventDefault(); e.stopPropagation(); menu.hidden = true; WLT.listmeta && WLT.listmeta.refresh(l.id); render(); } }));
    const dots = h('button', { type: 'button', class: 'wlt-ag-dots', 'aria-label': 'Liste menüsü', 'aria-haspopup': 'menu', text: '•••',
      onclick: (e) => { e.preventDefault(); e.stopPropagation(); const open = menu.hidden; closeMenus(menu); menu.hidden = !open; } });

    const drops = (!WLT.prefs || WLT.prefs.get('dropCounter')) && c && !c.error && WLT.prices && WLT.prices.ready() ? WLT.prices.dropCount(c.preview) : 0;
    const cov = cover(c);
    if (drops) cov.append(h('span', { class: 'wlt-ag-drop', title: 'Fiyatı son değişimde düşen ürün sayısı (yerel fiyat geçmişine göre)', text: `⬇ ${drops} üründe indirim` }));
    const tag = WLT.tags && WLT.tags.visible() ? WLT.tags.get(l.id) : null;
    if (tag && tag.c) cov.style.setProperty('--wlt-tag', tag.c);
    if (tag && tag.c) cov.classList.add('wlt-ag-tagged');
    const a = h('a', { class: 'wlt-ag-card' + (loading ? ' wlt-ag-busy' : ''), href: url, 'data-id': l.id, title: l.name },
      cov,
      h('div', { class: 'wlt-ag-name' }, WLT.tags ? WLT.tags.chip(l.id) : null, l.name),
      h('div', { class: 'wlt-ag-meta', text: meta }));
    return h('div', { class: 'wlt-ag-cell' }, a, dots, menu);
  }

  // ---------------- ızgara ----------------
  function sorted(arr) {
    const by = {
      menu: (a, b) => a.idx - b.idx,
      recent: (a, b) => String((b.c && b.c.lastIso) || '').localeCompare(String((a.c && a.c.lastIso) || '')) || a.idx - b.idx,
      count: (a, b) => ((b.c && b.c.count) || 0) - ((a.c && a.c.count) || 0) || a.idx - b.idx,
      name: (a, b) => a.name.localeCompare(b.name, 'tr'),
    }[sort] || ((a, b) => a.idx - b.idx);
    return arr.slice().sort(by);
  }

  function matches(l) {
    if (!query) return true;
    const q = norm(query);
    if (norm(l.name).includes(q)) return true;
    // Ürün başlıklarında da ara (önizleme önbelleğinde ne varsa)
    return !!(l.c && l.c.preview && l.c.preview.some((i) => norm(i.title).includes(q)));
  }

  function render() {
    if (!pane || pane.hidden) return;
    const all = lists();
    const shown = sorted(all.filter(matches));
    const total = all.reduce((t, l) => t + ((l.c && l.c.count) || 0), 0);
    const pending = all.filter((l) => !l.c).length;
    const drops = (!WLT.prefs || WLT.prefs.get('dropCounter')) && WLT.prices && WLT.prices.ready() ? all.reduce((t, l) => t + (l.c && !l.c.error ? WLT.prices.dropCount(l.c.preview) : 0), 0) : 0;
    summaryEl.textContent = `${all.length} liste · ${total} ürün` + (drops ? ` · ⬇ ${drops} üründe indirim` : '') + (pending ? ` · ${pending} liste okunuyor…` : '') +
      (query ? ` · ${shown.length} eşleşme` : '');
    gridEl.replaceChildren(...(shown.length ? shown.map(card) : [h('div', { class: 'wlt-ag-none', text: 'Eşleşen liste yok 🍃' })]));
  }

  function buildPane() {
    const search = h('input', { type: 'search', class: 'wlt-ag-search', placeholder: 'Ara (liste ya da ürün adı)', 'aria-label': 'Listelerde ara' });
    let t = null;
    search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { query = search.value.trim(); render(); }, 120); });
    const sel = h('select', { class: 'wlt-ag-sort', 'aria-label': 'Sırala' },
      h('option', { value: 'menu', text: 'Menü sırası' }),
      h('option', { value: 'recent', text: 'Son eklenen' }),
      h('option', { value: 'count', text: 'Ürün sayısı' }),
      h('option', { value: 'name', text: 'Ada göre' }));
    sel.value = sort;
    sel.addEventListener('change', () => { sort = sel.value; try { localStorage.setItem(SORT_KEY, sort); } catch (_) { /* yoksay */ } render(); });
    summaryEl = h('div', { class: 'wlt-ag-summary' });
    gridEl = h('div', { class: 'wlt-ag-grid' });
    pane = h('div', { class: 'a-box a-box-tab a-tab-content wlt-ag-pane', id: 'wlt-all-tab', hidden: true },
      h('div', { class: 'wlt-ag-head' },
        h('h2', { class: 'wlt-ag-title', text: 'Tüm listelerim' }),
        h('div', { class: 'wlt-ag-tools' }, search, sel)),
      summaryEl,
      gridEl);
    const content = amazonContent();
    content.insertAdjacentElement('afterend', pane);
  }

  function setActive(on) {
    if (on && WLT.prices && !WLT.prices.ready()) WLT.prices.load();
    const ul = tabsUl();
    const content = amazonContent();
    if (!ul || !content) return;
    if (!pane) buildPane();
    [...ul.querySelectorAll(':scope > li.a-tab-heading')].forEach((li) => {
      if (li === tabLi) li.classList.toggle('a-active', on);
      else if (on) { if (li.classList.contains('a-active')) li.dataset.wltWasActive = '1'; li.classList.remove('a-active'); }
      else if (li.dataset.wltWasActive) { li.classList.add('a-active'); delete li.dataset.wltWasActive; }
    });
    content.hidden = on;
    pane.hidden = !on;
    document.body.classList.toggle('wlt-ag-on', on);
    if (on) {
      if (location.hash !== HASH) history.replaceState(null, '', location.pathname + location.search + HASH);
      render();
    } else if (location.hash === HASH) {
      history.replaceState(null, '', location.pathname + location.search);
    }
  }

  function injectTab() {
    const ul = tabsUl();
    const friends = ul && ul.querySelector('#friends-tab');
    if (!ul || !friends || ul.querySelector('#wlt-all-tab-li')) return !!tabLi;
    const a = h('a', { href: HASH, text: 'Tüm listelerim' });
    tabLi = h('li', { class: 'a-tab-heading a-size-large', id: 'wlt-all-tab-li' }, a);
    // Amazon'un a-tabs işleyicisi bizim sekmeyi ele almasın.
    a.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); setActive(true); }, true);
    friends.insertAdjacentElement('afterend', tabLi);
    return true;
  }

  // Dışarı tıklayınca kart menülerini kapat
  document.addEventListener('click', (e) => {
    if (!(e.target instanceof Element) || !e.target.closest('.wlt-ag-menu, .wlt-ag-dots')) closeMenus(null);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(null); });

  // Liste özetleri geldikçe ızgarayı tazele (toplu, kısa gecikmeyle)
  let rt = null;
  document.addEventListener('wlt:listmeta', () => { clearTimeout(rt); rt = setTimeout(render, 150); });
  for (const ev of ['wlt:prices', 'wlt:tags', 'wlt:prefs']) document.addEventListener(ev, () => { clearTimeout(rt); rt = setTimeout(render, 150); });

  function init() {
    if (!injectTab()) return false;
    if (location.hash === HASH) setActive(true);
    return true;
  }

  WLT.allgrid = { open: () => setActive(true), close: () => setActive(false) };
  for (const ms of [0, 800, 2500]) setTimeout(() => { if (!document.getElementById('wlt-all-tab-li')) init(); }, ms);
})();
