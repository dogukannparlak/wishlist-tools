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

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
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
