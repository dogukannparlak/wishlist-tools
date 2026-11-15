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

  // Küçük rozet: ⬇ %18 · en düşük 219,00 TL (+ başlıkta tüm geçmiş)
  function badge(asin, currentValue, { withSpark } = {}) {
    const s = stats(asin, currentValue);
    if (!s || s.points.length < 1) return null;
    const el = document.createElement('span');
    el.className = 'wlt-price';
    const parts = [];
    if (s.dropPct) { el.classList.add('wlt-price-down'); parts.push(`⬇ %${s.dropPct}`); }
    else if (s.risePct) { el.classList.add('wlt-price-up'); parts.push(`⬆ %${s.risePct}`); }
    if (s.max > s.min) parts.push(s.now <= s.min ? 'en düşük fiyat' : `en düşük ${fmtTL(s.min)}`);
    if (!parts.length) return null;   // fiyat hiç değişmemiş: gürültü yapma
    el.append(document.createTextNode(parts.join(' · ')));
    if (withSpark && s.points.length >= 2) el.append(' ', sparkline(s.points.concat(Number.isFinite(currentValue) ? [[today(), currentValue]] : [])));
    el.title = 'Fiyat geçmişi (yalnız bu bilgisayarda):\n' +
      s.points.slice(-12).map((p) => `${fmtDay(p[0])}  ${fmtTL(p[1])}`).join('\n') +
      (s.points.length > 12 ? `\n… (${s.points.length} gün)` : '');
    return el;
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

  WLT.prices = { record, stats, badge, decorateAll };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else setTimeout(init, 300);
})();
