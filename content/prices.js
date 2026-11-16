// Fiyat geçmişi (yalnız Amazon.com.tr, yalnız yerel). Liste özetleri sayfaları okurken
// her ürünün fiyatı günde bir nokta olarak saklanır; ek istek atılmaz.
// Depolama: ürün başına ayrı anahtar `wlt_p_<ASIN>` = { t: başlık, h: [[YYYY-MM-DD, fiyat], ...] }
// (sekmeler aynı anda yazsa da birbirini ezmez). SİLME YOK, DIŞ İSTEK YOK.
(function () {
  'use strict';
  const WLT = (globalThis.WLT = globalThis.WLT || {});
  const SEL = () => WLT.SEL;
  const dbg = (...a) => WLT.util && WLT.util.debug('[prices]', ...a);

  const PREFIX = 'wlt_p_';
  const MAX_POINTS = 180;          // ürün başına en fazla gün
  const mem = new Map();           // asin -> { t, h }
  let loaded = false;

  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const fmtTL = (v) => v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' TL';
  const fmtDay = (iso) => { const [y, m, d] = iso.split('-'); return `${d}.${m}.${y}`; };

  async function load() {
    if (loaded) return;
    try {
      const all = await chrome.storage.local.get(null);
      for (const [k, v] of Object.entries(all)) if (k.startsWith(PREFIX) && v && Array.isArray(v.h)) mem.set(k.slice(PREFIX.length), v);
    } catch (_) { /* yoksay */ }
    loaded = true;
    try { document.dispatchEvent(new CustomEvent('wlt:prices')); } catch (_) { /* yoksay */ }
  }

  // items: [{ asin, title, value }] — value sayı (TL) ya da null
  async function record(items) {
    await load();
    const day = today();
    const patch = {};
    for (const it of items || []) {
      if (!it || !it.asin || !Number.isFinite(it.value) || it.value <= 0) continue;
      const cur = mem.get(it.asin) || { t: it.title || '', h: [] };
      const last = cur.h[cur.h.length - 1];
      if (last && last[0] === day) {
        if (last[1] === it.value) continue;
        last[1] = it.value;               // aynı gün: son fiyat geçerli
      } else {
        cur.h.push([day, it.value]);
        if (cur.h.length > MAX_POINTS) cur.h.splice(0, cur.h.length - MAX_POINTS);
      }
      if (it.title) cur.t = it.title;
      mem.set(it.asin, cur);
      patch[PREFIX + it.asin] = cur;
    }
    const n = Object.keys(patch).length;
    if (n) {
      try { await chrome.storage.local.set(patch); } catch (e) { dbg('yazılamadı', e); }
      dbg('kaydedildi', n);
      decorateAll();
      try { document.dispatchEvent(new CustomEvent('wlt:prices')); } catch (_) { /* yoksay */ }
    }
  }

  // Özet: { now, prev, min, max, first, dropPct, points } ya da null (yeterli veri yoksa)
  function stats(asin, currentValue) {
    const rec = mem.get(asin);
    if (!rec || !rec.h.length) return null;
    const vals = rec.h.map((p) => p[1]);
    const now = Number.isFinite(currentValue) && currentValue > 0 ? currentValue : vals[vals.length - 1];
    // Önceki farklı fiyat (son değişimden önceki)
    let prev = null;
    for (let i = vals.length - 1; i >= 0; i--) if (vals[i] !== now) { prev = vals[i]; break; }
    const all = vals.concat(now);
    return {
      now, prev,
      min: Math.min(...all), max: Math.max(...all), first: vals[0],
      dropPct: prev && now < prev ? Math.round((1 - now / prev) * 100) : 0,
      risePct: prev && now > prev ? Math.round((now / prev - 1) * 100) : 0,
      points: rec.h,
    };
  }

  function sparkline(points, w = 64, hgt = 16) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', w); svg.setAttribute('height', hgt); svg.setAttribute('viewBox', `0 0 ${w} ${hgt}`);
    svg.setAttribute('class', 'wlt-spark'); svg.setAttribute('aria-hidden', 'true');
    const v = points.map((p) => p[1]);
    const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
    const step = v.length > 1 ? (w - 2) / (v.length - 1) : 0;
    const pts = v.map((y, i) => `${(1 + i * step).toFixed(1)},${(hgt - 2 - ((y - lo) / span) * (hgt - 4)).toFixed(1)}`).join(' ');
    const pl = document.createElementNS(ns, 'polyline');
    pl.setAttribute('points', pts); pl.setAttribute('fill', 'none'); pl.setAttribute('stroke', 'currentColor'); pl.setAttribute('stroke-width', '1.5');
    svg.append(pl);
    return svg;
  }

  // Küçük rozet: ⬇ %18 · en düşük 219,00 TL. Üzerine gelince ayrıntı paneli (tüm zamanlar + seçilebilir gün).
  function badge(asin, currentValue, { withSpark } = {}) {
    if (!(!WLT.prefs || WLT.prefs.get('priceBadges'))) return null;
    const s = stats(asin, currentValue);
    if (!s || s.points.length < 1) return null;
    const el = document.createElement('span');
    el.className = 'wlt-price';
    const parts = [];
    if (s.dropPct) { el.classList.add('wlt-price-down'); parts.push(`⬇ %${s.dropPct}`); }
    else if (s.risePct) { el.classList.add('wlt-price-up'); parts.push(`⬆ %${s.risePct}`); }
    const atLow = s.max > s.min && s.now <= s.min;
    if (atLow) { el.classList.add('wlt-price-low'); parts.push('★ şimdi en düşükte'); }
    else if (s.max > s.min) parts.push(`en düşük ${fmtTL(s.min)}`);
    if (!parts.length) return null;   // fiyat hiç değişmemiş: gürültü yapma
    el.append(document.createTextNode(parts.join(' · ')));
    if (withSpark && s.points.length >= 2) el.append(' ', sparkline(s.points.concat(Number.isFinite(currentValue) ? [[today(), currentValue]] : [])));
    el.dataset.asin = asin;
    if (Number.isFinite(currentValue)) el.dataset.now = String(currentValue);
    el.tabIndex = 0;
    el.setAttribute('aria-label', parts.join(', ') + ' — fiyat geçmişi için üzerine gel');
    return el;
  }

  // ---------------- ayrıntı paneli (rozetin üzerine gelince) ----------------
  const DAYS_KEY = 'wlt_price_days';
  const DAY_CHOICES = [[7, '7 gün'], [12, '12 gün'], [30, '30 gün'], [90, '90 gün'], [0, 'Tümü']];
  let days = 12;
  try { chrome.storage.local.get(DAYS_KEY).then((r) => { if (Number.isFinite(r[DAYS_KEY])) days = r[DAYS_KEY]; }).catch(() => {}); } catch (_) { /* yoksay */ }

  let pop = null, popFor = null, hideT = null;
  const isoDaysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n + 1); return d.toISOString().slice(0, 10); };

  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function fillPop(badgeEl) {
    const asin = badgeEl.dataset.asin;
    const cur = parseFloat(badgeEl.dataset.now);
    const s = stats(asin, cur);
    if (!s) return false;
    const all = s.points.map((p) => p[1]).concat(Number.isFinite(cur) && cur > 0 ? [cur] : []);
    const avg = all.reduce((t, v) => t + v, 0) / all.length;
    const atLow = s.max > s.min && s.now <= s.min;
    const kids = [];
    kids.push(el('div', 'wlt-pp-now', `Şimdi ${fmtTL(s.now)}`));
    if (atLow) kids.push(el('div', 'wlt-pp-low', '★ Şimdi kayıtlı en düşük fiyatta'));
    const grid = el('div', 'wlt-pp-stats');
    for (const [k, v] of [['En düşük', s.min], ['Ortalama', avg], ['En yüksek', s.max]]) {
      const c = el('div', 'wlt-pp-stat'); c.append(el('span', null, k), el('b', null, fmtTL(v))); grid.append(c);
    }
    kids.push(grid);
    kids.push(el('div', 'wlt-pp-note', `Tüm zamanlar = kayıtlı ${s.points.length} gün (ilk: ${fmtDay(s.points[0][0])})`));
    const sel = el('select', 'wlt-pp-days');
    sel.setAttribute('aria-label', 'Gösterilecek gün sayısı');
    for (const [v, t] of DAY_CHOICES) { const o = el('option', null, t); o.value = String(v); sel.append(o); }
    sel.value = String(days);
    sel.addEventListener('change', () => {
      days = parseInt(sel.value, 10) || 0;
      try { chrome.storage.local.set({ [DAYS_KEY]: days }); } catch (_) { /* yoksay */ }
      fillPop(badgeEl);
    });
    const head = el('div', 'wlt-pp-head'); head.append(el('span', null, 'Geçmiş'), sel);
    kids.push(head);
    const from = days ? isoDaysAgo(days) : '';
    // Bugünkü fiyat henüz kaydedilmemiş olabilir: listeye ve grafiğe ekle.
    const series = s.points.map((p) => p.slice());
    if (Number.isFinite(cur) && cur > 0) {
      const last = series[series.length - 1];
      if (last && last[0] === today()) last[1] = cur; else series.push([today(), cur]);
    }
    const pts = series.filter((p) => p[0] >= from).reverse();
    const list = el('div', 'wlt-pp-list');
    if (!pts.length) list.append(el('div', 'wlt-pp-empty', 'Bu aralıkta kayıt yok'));
    for (const [d, v] of pts) {
      const r = el('div', 'wlt-pp-row' + (v === s.min && s.max > s.min ? ' wlt-pp-rowlow' : ''));
      r.append(el('span', null, fmtDay(d)), el('b', null, fmtTL(v)));
      list.append(r);
    }
    kids.push(list);
    if (pts.length >= 2) kids.push(sparkline(pts.slice().reverse(), 236, 36));
    kids.push(el('div', 'wlt-pp-foot', 'Yalnız bu bilgisayarda · Amazon\'u açtığın günler kaydedilir'));
    pop.replaceChildren(...kids);
    return true;
  }

  function placePop(badgeEl) {
    const r = badgeEl.getBoundingClientRect();
    const w = pop.offsetWidth, ht = pop.offsetHeight;
    let left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
    let top = r.bottom + 6;
    if (top + ht > window.innerHeight - 8) top = Math.max(8, r.top - ht - 6);
    pop.style.left = left + 'px'; pop.style.top = top + 'px';
  }

  function showPop(badgeEl) {
    clearTimeout(hideT);
    if (!pop) {
      pop = el('div', 'wlt-pp');
      pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-label', 'Fiyat geçmişi');
      pop.addEventListener('mouseenter', () => clearTimeout(hideT));
      pop.addEventListener('mouseleave', () => schedHide());
      pop.addEventListener('click', (e) => { e.stopPropagation(); if (e.target.tagName !== 'SELECT') e.preventDefault(); });
    }
    if (popFor === badgeEl && pop.isConnected && !pop.hidden) return;
    if (!fillPop(badgeEl)) return;
    popFor = badgeEl;
    pop.hidden = false;
    document.body.append(pop);
    placePop(badgeEl);
  }
  function schedHide() { clearTimeout(hideT); hideT = setTimeout(hidePop, 220); }
  function hidePop() { if (pop && !(pop.contains(document.activeElement) && document.activeElement.tagName === 'SELECT')) { pop.hidden = true; popFor = null; } }

  if (typeof document !== 'undefined' && location.pathname.startsWith('/hz/wishlist/')) {
    const badgeOf = (t) => (t instanceof Element ? t.closest('.wlt-price[data-asin]') : null);
    document.addEventListener('mouseover', (e) => { const b = badgeOf(e.target); if (b) showPop(b); });
    document.addEventListener('mouseout', (e) => { const b = badgeOf(e.target); if (b && !b.contains(e.relatedTarget) && !(pop && pop.contains(e.relatedTarget))) schedHide(); });
    document.addEventListener('focusin', (e) => { const b = badgeOf(e.target); if (b) showPop(b); else if (pop && !pop.contains(e.target)) hidePop(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pop && !pop.hidden) hidePop(); });
    document.addEventListener('wlt:prefs', () => { if (pop) hidePop(); decorateAll(); });
    window.addEventListener('scroll', () => { if (pop && !pop.hidden && !pop.matches(':hover')) hidePop(); }, { passive: true, capture: true });
  }

  // Liste önizlemesindeki ürünlerden kaçında fiyat düştü (kart sayacı için)
  function dropCount(items) {
    let n = 0;
    for (const i of items || []) { if (!i || !i.asin) continue; const s = stats(i.asin, i.pv); if (s && s.dropPct > 0) n++; }
    return n;
  }

  // Açık liste sayfasındaki ürün satırlarına rozet (her zaman görünür, düzenleme modundan bağımsız)
  function decorateRow(li) {
    const { asin } = WLT.dom.asinOf(li);
    if (!asin) return;
    li.querySelectorAll(':scope .wlt-price').forEach((e) => e.remove());
    const priceVal = parseFloat(li.dataset.price);
    const b = badge(asin, Number.isFinite(priceVal) ? priceVal : NaN, { withSpark: true });
    if (!b) return;
    const priceEl = li.querySelector(SEL().itemPriceOffscreen);
    const anchor = (priceEl && priceEl.closest('.a-price')) || li.querySelector(`#itemInfo_${li.dataset.itemid}`);
    if (anchor) anchor.insertAdjacentElement('afterend', b);
  }

  function decorateAll() {
    if (!WLT.dom || !SEL()) return;
    document.querySelectorAll(`${SEL().itemsContainer} ${SEL().itemRow}`).forEach(decorateRow);
  }

  // Açık listenin satırları: yüklendikçe kaydet ve rozetle
  function scanLive() {
    const rows = [...document.querySelectorAll(`${SEL().itemsContainer} ${SEL().itemRow}:not(.wlt-moved)`)];
    const items = rows.map((li) => {
      const it = WLT.dom.readItem(li);
      return { asin: it.asin, title: it.title, value: it.price && it.price.value };
    });
    record(items);
    decorateAll();
  }

  async function init() {
    const ul = document.querySelector(SEL().itemsContainer);
    if (!ul) return;              // liste sayfası değil: hiçbir şey yapma (kayıt listmeta üzerinden gelir)
    await load();
    scanLive();
    let t = null;
    new MutationObserver((muts) => {
      if (muts.every((m) => [...m.addedNodes].every((n) => n.nodeType !== 1 || (n.classList && (n.classList.contains('wlt-price') || n.closest('.wlt-price')))))) return;
      clearTimeout(t);
      t = setTimeout(scanLive, 400);
    }).observe(ul, { childList: true, subtree: false });
  }

  WLT.prices = { record, stats, badge, decorateAll, dropCount, ready: () => loaded, load };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else setTimeout(init, 300);
})();
