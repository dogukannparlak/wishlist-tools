// WLT.localBackup — eklenti verisini repo klasöründeki yedek/ dizinine yazar (native/wlt_host.py üzerinden).
// Arka plan (background.js) ve ayarlar sayfası kullanır. Chrome bir eklentinin kendi klasörüne yazmasına
// izin vermediği için yazma işini yerel Python betiği yapar; kurulum: ./native/install.sh <kimlik>.
(function () {
  'use strict';
  const WLT = (globalThis.WLT = globalThis.WLT || {});
  const HOST = 'com.wishlisttools.backup';
  const STATUS_KEY = 'wlt_bk';
  // Yedeğe girmeyenler: yarım iş, sekme kilidi, yedek durumu, liste özetleri (büyük; 1–2 dk'da yeniden okunur)
  const skip = (k) => k === 'wlt_job' || k === 'wlt_lmbg' || k === STATUS_KEY || k === 'wlt_bk_fresh' || k.startsWith('wlt_lm_') || k === 'wlt_listmeta';

  function call(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendNativeMessage(HOST, msg, (res) => {
          const err = chrome.runtime.lastError;
          if (err) resolve({ ok: false, error: err.message, missing: /not found|forbidden/i.test(err.message) });
          else resolve(res || { ok: false, error: 'yanıt yok' });
        });
      } catch (e) { resolve({ ok: false, error: String((e && e.message) || e) }); }
    });
  }

  async function collect() {
    const all = await chrome.storage.local.get(null);
    const data = {};
    for (const [k, v] of Object.entries(all)) if (k.startsWith('wlt_') && !skip(k)) data[k] = v;
    return data;
  }

  async function setStatus(s) {
    try { await chrome.storage.local.set({ [STATUS_KEY]: Object.assign({ at: Date.now() }, s) }); } catch (_) { /* yoksay */ }
  }
  async function status() {
    try { return (await chrome.storage.local.get(STATUS_KEY))[STATUS_KEY] || null; } catch (_) { return null; }
  }

  // force: yedektekinden az veriyle de üzerine yaz (yalnız kullanıcı "Şimdi yedekle (üzerine yaz)" derse)
  async function save(reason, force) {
    const data = await collect();
    const m = chrome.runtime.getManifest();
    const res = await call({ cmd: 'save', data, force: !!force, meta: { reason: reason || '', version: m.version_name || m.version } });
    await setStatus(res && res.ok ? { ok: true, bytes: res.bytes, path: res.path, reason }
      : { ok: false, error: res && res.error, missing: !!(res && res.missing), shrink: (res && res.shrink) || null });
    return res;
  }

  // Parça parça oku (Chrome'a giden native mesaj en fazla 1 MB)
  async function load(name) {
    let text = '', offset = 0;
    for (let i = 0; i < 1000 && offset != null; i++) {
      const r = await call({ cmd: 'load', name, offset });
      if (!r || !r.ok) throw new Error((r && r.error) || 'okunamadı');
      text += r.chunk;
      offset = r.next;
    }
    return JSON.parse(text);
  }

  WLT.localBackup = { HOST, STATUS_KEY, call, save, load, status, ping: () => call({ cmd: 'ping' }), list: () => call({ cmd: 'list' }), skip };
})();
