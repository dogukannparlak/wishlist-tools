// Arka plan: eklenti verisi değişince repo klasöründeki yedek/ dizinine kendiliğinden yedek alır.
// Günlük, etiket ve ayar değişikliği → birkaç saniye içinde; yalnız fiyat geçmişi değiştiyse en sık 15 dk'da bir.
// Yerel yazıcı kurulu değilse 1 saat bekler, tekrar dener. Ayarlardan kapatılabilir (localBackup).
importScripts('lib/localbackup.js');
const WLT = globalThis.WLT;
const SOON_MS = 4000;
const PRICE_EVERY_MS = 15 * 60 * 1000;
const MISSING_BACKOFF_MS = 60 * 60 * 1000;

let timer = null;
let lastRun = 0;

async function enabled() {
  try { const v = (await chrome.storage.local.get('wlt_set_localBackup')).wlt_set_localBackup; return v !== false; } catch (_) { return true; }
}

async function run(reason) {
  timer = null;
  if (!(await enabled())) return;
  // Sıfırdan kurulum: kullanıcı geri yükleyene ya da "yeni başla" diyene kadar otomatik yedek yok
  if ((await chrome.storage.local.get('wlt_bk_fresh')).wlt_bk_fresh) return;
  const st = await WLT.localBackup.status();
  if (st && st.missing && Date.now() - st.at < MISSING_BACKOFF_MS && reason !== 'elle') return;
  lastRun = Date.now();
  await WLT.localBackup.save(reason);
}

function schedule(delay, reason) {
  if (timer) return;
  timer = setTimeout(() => run(reason), delay);
}

// ---------------- okunabilir olay günlüğü (yedek/log.txt) ----------------
// Depodaki değişikliklerin eski/yeni değerlerinden satır üretir: taşıma/geri alma, fiyat değişimi,
// liste ürün sayısı, etiket, ayar, yedek. Satırlar biriktirilip yerel yazıcıya topluca gönderilir.
const pending = [];
let flushT = null;
const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => { d = d ? new Date(d) : new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
const tl = (v) => (Number.isFinite(v) ? v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' TL' : '?');
const short = (t, n = 70) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const KIND = (k) => k.padEnd(10, ' ');
function line(kind, text, when) { pending.push(`${stamp(when)}  ${KIND(kind)} ${text}`); }

async function flush() {
  flushT = null;
  if (!pending.length || !(await enabled())) { pending.length = 0; return; }
  const st = await WLT.localBackup.status();
  if (st && st.missing && Date.now() - st.at < MISSING_BACKOFF_MS) return;  // yazıcı yok: bekle, satırları tut
  const lines = pending.splice(0, pending.length);
  const r = await WLT.localBackup.call({ cmd: 'append', lines });
  if (!r || !r.ok) pending.unshift(...lines.slice(-2000));
}
function scheduleFlush() { if (!flushT) flushT = setTimeout(flush, 2000); }

// ASIN → liste adları (fiyat satırında hangi listede olduğu yazsın); 5 dk önbellek
let asinLists = null, asinAt = 0;
async function listsOf(asin) {
  if (!asinLists || Date.now() - asinAt > 5 * 60 * 1000) {
    const all = await chrome.storage.local.get(null);
    const names = {};
    for (const l of all.wlt_lmidx || []) if (l && l.id) names[l.id] = l.name;
    asinLists = {};
    for (const [k, v] of Object.entries(all)) {
      if (!k.startsWith('wlt_lm_') || !v || !Array.isArray(v.preview)) continue;
      const n = names[k.slice(7)] || k.slice(7);
      for (const it of v.preview) if (it && it.asin) { const a = (asinLists[it.asin] = asinLists[it.asin] || []); if (!a.includes(n)) a.push(n); }
    }
    asinAt = Date.now();
  }
  return asinLists[asin] || [];
}
async function listName(id) {
  const idx = (await chrome.storage.local.get('wlt_lmidx')).wlt_lmidx || [];
  const l = idx.find((x) => x && x.id === id);
  return l ? l.name : id;
}

const ST = { success: '✓', error: '✗', skipped: '↷' };
async function describe(changes) {
  for (const [k, ch] of Object.entries(changes)) {
    const o = ch.oldValue, n = ch.newValue;
    if (k === 'wlt_log') {
      const seen = new Set((Array.isArray(o) ? o : []).map((e) => e && e.id));
      const add = (Array.isArray(n) ? n : []).filter((e) => e && !seen.has(e.id));
      if (!Array.isArray(n) || (Array.isArray(o) && o.length && !n.length)) { line('GÜNLÜK', 'eklentinin taşıma günlüğü temizlendi'); continue; }
      for (const e of add) {
        const kind = e.type === 'undo' ? 'GERİ AL' : 'TAŞIMA';
        line(kind, `${ST[e.status] || e.status} “${short(e.title || e.asin)}” (${e.asin || '-'}) ${(e.source && e.source.name) || '?'} → ${(e.target && e.target.name) || '?'}${e.error ? ' · ' + short(e.error, 90) : ''}`, e.ts);
      }
    } else if (k.startsWith('wlt_p_')) {
      const ov = o && o.h && o.h.length ? o.h[o.h.length - 1][1] : null;
      const nv = n && n.h && n.h.length ? n.h[n.h.length - 1][1] : null;
      if (ov == null || nv == null || ov === nv) continue;      // ilk kayıt ya da değişmeyen fiyat: satır yok
      const asin = k.slice(6);
      const pct = Math.round((nv / ov - 1) * 100);
      const lists = await listsOf(asin);
      line('FİYAT', `${nv < ov ? '⬇' : '⬆'} %${Math.abs(pct)} “${short(n.t || asin)}” (${asin}) ${tl(ov)} → ${tl(nv)}${lists.length ? ' · ' + lists.join(', ') : ''}`);
    } else if (k.startsWith('wlt_lm_')) {
      const oc = o && Number.isFinite(o.count) ? o.count : null, nc = n && Number.isFinite(n.count) ? n.count : null;
      if (oc == null || nc == null || oc === nc) continue;
      line('LİSTE', `${await listName(k.slice(7))}: ${oc} → ${nc} ürün`);
      asinLists = null;
    } else if (k === 'wlt_tags') {
      const ot = o || {}, nt = n || {};
      for (const id of new Set([...Object.keys(ot), ...Object.keys(nt)])) {
        const a = ot[id], b = nt[id];
        if (JSON.stringify(a) === JSON.stringify(b)) continue;
        const fmt = (t) => (t ? [t.e, t.c].filter(Boolean).join(' ') || '—' : 'yok');
        line('ETİKET', `${await listName(id)}: ${fmt(a)} → ${fmt(b)}`);
      }
    } else if (k.startsWith('wlt_set_') || k === 'wlt_price_days') {
      const name = k.replace(/^wlt_set_/, '');
      if (name === 'recentTargets' || name === 'lastBackupAt' || name === 'lastBackupFile') continue;
      if (JSON.stringify(o) === JSON.stringify(n)) continue;
      line('AYAR', `${name}: ${JSON.stringify(o ?? null)} → ${JSON.stringify(n ?? null)}`);
    } else if (k === WLT.localBackup.STATUS_KEY && n && !n.ok && !n.missing && (!o || o.error !== n.error)) {
      line('YEDEK', `✗ ${n.error || 'yazılamadı'}`);
    }
  }
  if (pending.length) scheduleFlush();
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  describe(changes).catch(() => {});
  const keys = Object.keys(changes).filter((k) => k.startsWith('wlt_') && !WLT.localBackup.skip(k));
  if (!keys.length) return;
  const important = keys.some((k) => !k.startsWith('wlt_p_'));
  if (important) schedule(SOON_MS, 'değişiklik');
  else if (Date.now() - lastRun > PRICE_EVERY_MS) schedule(SOON_MS, 'fiyat');
});

chrome.runtime.onStartup.addListener(() => schedule(10000, 'açılış'));
chrome.runtime.onInstalled.addListener(async (d) => {
  if (d.reason === 'install') {
    const all = await chrome.storage.local.get(null);
    const empty = !Object.keys(all).some((k) => k === 'wlt_log' || k.startsWith('wlt_p_'));
    if (empty) await chrome.storage.local.set({ wlt_bk_fresh: true });
  }
  schedule(10000, 'kurulum');
});
