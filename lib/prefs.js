// WLT.prefs — özellik ayarları (açık/kapalı anahtarlar). storage.js'e bağımlı değil: arka plan
// içerik betiğinde de çalışır. Değerler `wlt_set_<ad>` anahtarlarında (storage.js ile aynı biçim).
(function () {
  'use strict';
  const WLT = (globalThis.WLT = globalThis.WLT || {});
  const PFX = 'wlt_set_';
  const DEFAULTS = {
    priceBadges: true,   // ürünlerde fiyat rozeti + panel
    dropCounter: true,   // Tüm listelerim kartlarında indirim sayacı
    moveAnim: true,      // taşınan satır kayarak kaybolsun
    tagsOn: true,        // liste etiketlerini göster
    bgRefresh: true,     // diğer Amazon sayfalarında sessiz yenileme
    refreshMin: 30,      // liste özetleri kaç dakikada bir eskir
    localBackup: true,   // repo klasöründeki yedek/ dizinine otomatik yedek (native/install.sh gerekir)
  };
  const vals = Object.assign({}, DEFAULTS);
  let ready = false;
  const waiters = [];

  const get = (k) => (k in vals ? vals[k] : DEFAULTS[k]);
  const whenReady = () => (ready ? Promise.resolve(vals) : new Promise((r) => waiters.push(r)));

  async function load() {
    try {
      const keys = Object.keys(DEFAULTS).map((k) => PFX + k);
      const r = await chrome.storage.local.get(keys);
      for (const k of Object.keys(DEFAULTS)) if (r[PFX + k] !== undefined) vals[k] = r[PFX + k];
    } catch (_) { /* varsayılanlar */ }
    ready = true;
    waiters.splice(0).forEach((f) => f(vals));
  }

  async function set(patch) {
    const obj = {};
    for (const [k, v] of Object.entries(patch || {})) { vals[k] = v; obj[PFX + k] = v; }
    try { await chrome.storage.local.set(obj); } catch (_) { /* yoksay */ }
  }

  try {
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== 'local') return;
      let changed = false;
      for (const k of Object.keys(DEFAULTS)) {
        if (ch[PFX + k]) { vals[k] = ch[PFX + k].newValue === undefined ? DEFAULTS[k] : ch[PFX + k].newValue; changed = true; }
      }
      if (changed && typeof document !== 'undefined') {
        try { document.dispatchEvent(new CustomEvent('wlt:prefs')); } catch (_) { /* yoksay */ }
      }
    });
  } catch (_) { /* yoksay */ }

  WLT.prefs = { DEFAULTS, get, set, whenReady, all: () => Object.assign({}, vals) };
  load();
})();
