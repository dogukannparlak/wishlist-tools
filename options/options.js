// Ayarlar sayfası: özellik anahtarları + eklenti verisini dışa/içe aktarma.
// İçe aktarma yalnız BİRLEŞTİRİR; hiçbir yerel kaydı silmez ya da daha eskisiyle ezmez.
(function () {
  'use strict';
  const WLT = globalThis.WLT;
  const $ = (id) => document.getElementById(id);
  const area = () => chrome.storage.local;
  const KIND = 'wishlist-tools-data';
  const SKIP = new Set(['wlt_job', 'wlt_lmbg', 'wlt_bk', 'wlt_bk_fresh']);   // yarım iş ve sekme kilidi taşınmaz
  const PRICE_MAX = 180;
  const LOG_LIMIT = (WLT.store && WLT.store.LOG_LIMIT) || 5000;

  let savedT = null;
  function saved() {
    const s = $('saved');
    s.hidden = false;
    clearTimeout(savedT);
    savedT = setTimeout(() => { s.hidden = true; }, 1400);
  }

  // ---------------- ayarlar ----------------
  async function initPrefs() {
    const v = await WLT.prefs.whenReady();
    for (const cb of document.querySelectorAll('[data-pref]')) {
      cb.checked = !!v[cb.dataset.pref];
      cb.addEventListener('change', async () => { await WLT.prefs.set({ [cb.dataset.pref]: cb.checked }); saved(); });
    }
    const rm = $('refreshMin');
    rm.value = String(v.refreshMin);
    if (rm.value !== String(v.refreshMin)) rm.value = '30';
    rm.addEventListener('change', async () => { await WLT.prefs.set({ refreshMin: parseInt(rm.value, 10) }); saved(); });

    const pd = $('priceDays');
    const r = await area().get('wlt_price_days');
    pd.value = String(Number.isFinite(r.wlt_price_days) ? r.wlt_price_days : 12);
    pd.addEventListener('change', async () => { await area().set({ wlt_price_days: parseInt(pd.value, 10) }); saved(); });

    const dbg = $('debug');
    dbg.checked = !!(await WLT.store.getSettings()).debug;
    dbg.addEventListener('change', async () => { await WLT.store.setSettings({ debug: dbg.checked }); saved(); });
  }

  // ---------------- veri özeti ----------------
  function summarize(data) {
    const keys = Object.keys(data);
    const log = Array.isArray(data.wlt_log) ? data.wlt_log : [];
    return {
      prices: keys.filter((k) => k.startsWith('wlt_p_')).length,
      log: log.length,
      batches: new Set(log.map((e) => e.batchId)).size,
      tags: Object.keys(data.wlt_tags || {}).length,
      lists: keys.filter((k) => k.startsWith('wlt_lm_')).length,
    };
  }

  async function renderStats() {
    const all = await area().get(null);
    const s = summarize(all);
    let bytes = 0;
    try { bytes = await area().getBytesInUse(null); } catch (_) { /* yoksay */ }
    const cell = (n, label) => { const d = document.createElement('div'); d.className = 'stat'; const b = document.createElement('b'); b.textContent = n; const sp = document.createElement('span'); sp.textContent = label; d.append(b, sp); return d; };
    $('stats').replaceChildren(
      cell(s.prices, 'ürünün fiyat geçmişi'),
      cell(s.batches, `taşıma işlemi (${s.log} kayıt)`),
      cell(s.tags, 'liste etiketi'),
      cell(s.lists, 'liste özeti'),
      cell((bytes / 1024 / 1024).toFixed(2) + ' MB', 'kullanılan alan (sınır 10 MB)'));
  }

  // ---------------- dışa aktar ----------------
  async function onExport() {
    const all = await area().get(null);
    const data = {};
    for (const [k, v] of Object.entries(all)) if (k.startsWith('wlt_') && !SKIP.has(k)) data[k] = v;
    const { lists } = WLT.localBackup.annotate(data, all);   // liste adları (yalnız dosyada)
    const ver = chrome.runtime.getManifest();
    WLT.util.downloadJson(`wishlist-tools-veri-${WLT.util.fileStamp()}.json`, {
      kind: KIND, schemaVersion: 1, exportedAt: new Date().toISOString(),
      tool: { name: 'wishlist-tools', version: ver.version_name || ver.version },
      summary: summarize(data), lists, data,
    });
  }

  // ---------------- içe aktar (birleştir) ----------------
  function mergePrice(local, inc) {
    if (!inc || !Array.isArray(inc.h)) return null;
    inc = { t: inc.t, h: inc.h };                          // yedekteki `lists` açıklaması depoya girmez
    if (!local || !Array.isArray(local.h)) return { t: inc.t || '', h: inc.h.slice(-PRICE_MAX) };
    const byDay = new Map(inc.h.map((p) => [p[0], p[1]]));
    for (const p of local.h) byDay.set(p[0], p[1]);          // aynı gün: yerel kazanır
    const h = [...byDay.entries()].filter((p) => Number.isFinite(p[1])).sort((a, b) => a[0].localeCompare(b[0])).slice(-PRICE_MAX);
    if (h.length === local.h.length) return null;           // yeni gün yok
    return { t: local.t || inc.t || '', h };
  }

  const logKey = (e) => [e.batchId, e.itemId || '', e.asin || '', e.ts || '', e.type || '', e.status || ''].join('|');

  // Birleştir: { lines } döner; dosya geçersizse Error fırlatır.
  async function mergeData(json) {
    if (json && json.kind !== KIND && json.schemaVersion && Array.isArray(json.lists)) throw new Error('Bu bir liste yedeği (wishlist-backup). Liste içerikleri zaten Amazon\'da duruyor; buraya “Dışa aktar” ile alınan wishlist-tools-veri-….json dosyası yüklenir.');
    if (!json || json.kind !== KIND || typeof json.data !== 'object') throw new Error('Bu dosya Amazon Wishlist Tool veri dosyası değil.');
    const local = await area().get(null);
    const patch = {};
    const n = { prices: 0, priceDays: 0, log: 0, tags: 0, lists: 0, other: 0 };
    for (const [k, v] of Object.entries(json.data)) {
      if (!k.startsWith('wlt_') || SKIP.has(k)) continue;
      if (k.startsWith('wlt_p_')) {
        const m = mergePrice(local[k], v);
        if (m) { patch[k] = m; n.prices++; n.priceDays += m.h.length - ((local[k] && local[k].h && local[k].h.length) || 0); }
      } else if (k === 'wlt_log') {
        if (!Array.isArray(v)) continue;
        const cur = Array.isArray(local.wlt_log) ? local.wlt_log : [];
        const seen = new Set(cur.map(logKey));
        const add = v.filter((e) => e && e.batchId && !seen.has(logKey(e)));
        if (add.length) {
          patch.wlt_log = cur.concat(add).sort((a, b) => String(a.ts || '').localeCompare(String(b.ts || ''))).slice(-LOG_LIMIT);
          n.log = add.length;
        }
      } else if (k === 'wlt_tags') {
        const cur = Object.assign({}, local.wlt_tags || {});
        let added = 0;
        for (const [id, t] of Object.entries(v || {})) if (!cur[id] && t) { cur[id] = { e: t.e || '', c: t.c || '' }; added++; }
        if (added) { patch.wlt_tags = cur; n.tags = added; }
      } else if (k.startsWith('wlt_lm_')) {
        if (!local[k] || ((v && v.fetchedAt) || 0) > ((local[k] && local[k].fetchedAt) || 0)) { patch[k] = v; n.lists++; }
      } else if (local[k] === undefined) {
        patch[k] = v; n.other++;                              // ayarlar vb.: yalnız eksikse
      }
    }
    if (Object.keys(patch).length) await area().set(patch);
    const lines = [];
    if (n.prices) lines.push(`${n.prices} ürünün fiyat geçmişi (+${n.priceDays} gün)`);
    if (n.log) lines.push(`${n.log} günlük kaydı (geri alma bunlarla çalışır)`);
    if (n.tags) lines.push(`${n.tags} liste etiketi`);
    if (n.lists) lines.push(`${n.lists} liste özeti`);
    if (n.other) lines.push(`${n.other} ayar`);
    return { lines, when: json.exportedAt };
  }

  function showMerge(out, res) {
    out.hidden = false;
    out.className = 'result';
    if (!res.lines.length) { out.textContent = 'Yeni bir şey yok: bu dosyadaki her şey zaten burada.'; return; }
    out.replaceChildren(document.createTextNode(`✓ Birleştirildi (${res.when ? new Date(res.when).toLocaleString('tr-TR') : 'tarihsiz'} tarihli yedek):`));
    const ul = document.createElement('ul');
    for (const l of res.lines) { const li = document.createElement('li'); li.textContent = l; ul.append(li); }
    out.append(ul, document.createTextNode('Açık Amazon sekmelerini yenile.'));
  }
  function showErr(out, msg) { out.hidden = false; out.className = 'result err'; out.textContent = msg; }

  async function onImportFile(file) {
    const out = $('importResult');
    out.hidden = false; out.className = 'result'; out.textContent = 'Okunuyor…';
    let json;
    try { json = JSON.parse(await file.text()); } catch (e) { return showErr(out, 'Dosya JSON değil: ' + e.message); }
    try { showMerge(out, await mergeData(json)); } catch (e) { return showErr(out, e.message); }
    renderStats();
  }

  // ---------------- yerel yedek (yedek/ klasörü) ----------------
  const LB = () => WLT.localBackup;
  const fmtBytes = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
  const fmtWhen = (ms) => new Date(ms).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  async function restoreFrom(name) {
    const out = $('lbResult');
    out.hidden = false; out.className = 'result'; out.textContent = `${name} okunuyor…`;
    try {
      const res = await mergeData(await LB().load(name));
      await area().remove('wlt_bk_fresh');
      showMerge(out, res);
    } catch (e) { showErr(out, 'Geri yüklenemedi: ' + e.message); }
    renderStats();
    renderLocal();
  }

  async function renderLocal() {
    const st = $('lbStatus');
    const fresh = (await area().get('wlt_bk_fresh')).wlt_bk_fresh;
    const ping = await LB().ping();
    $('lbSetup').hidden = !!ping.ok;
    $('lbBtns').hidden = !ping.ok;
    $('lbFresh').hidden = !(fresh && ping.ok && ping.files && ping.files.length);
    if (!ping.ok) {
      st.innerHTML = '';
      st.append(Object.assign(document.createElement('span'), { className: 'bad', textContent: ping.missing ? '✗ Yerel yazıcı kurulu değil.' : '✗ Yerel yazıcıya ulaşılamadı: ' + ping.error }));
      $('lbCmd').textContent = `./native/install.sh ${chrome.runtime.id}`;
      $('lbFiles').replaceChildren();
      return;
    }
    const s = await LB().status();
    const parts = [`✓ Bağlı · ${ping.dir}`];
    if (fresh) parts.push('otomatik yedek duraklatıldı (sıfırdan kurulum)');
    else if (s && s.ok) parts.push(`son yedek ${fmtWhen(s.at)} (${fmtBytes(s.bytes || 0)})`);
    st.replaceChildren(Object.assign(document.createElement('span'), { className: 'ok', textContent: parts.join(' · ') }));
    if (s && !s.ok && !s.missing) st.append(document.createElement('br'), Object.assign(document.createElement('span'), { className: 'bad', textContent: `Son deneme ${fmtWhen(s.at)}: ${s.error}` }));
    $('lbForce').hidden = !(s && s.shrink);
    const rows = (ping.files || []).map((f) => {
      const row = document.createElement('div'); row.className = 'file';
      const nm = document.createElement('span'); nm.className = 'name'; nm.textContent = f.name === 'veri-son.json' ? '⭐ veri-son.json (en son)' : f.name.replace('gunluk/', '📅 ');
      const meta = document.createElement('span'); meta.className = 'meta'; meta.textContent = `${fmtWhen(f.mtime)} · ${fmtBytes(f.bytes)}`;
      const b = document.createElement('button'); b.className = 'btn small'; b.textContent = '↩ Geri yükle';
      b.title = 'Birleştirir; buradaki hiçbir şeyi silmez';
      b.addEventListener('click', () => restoreFrom(f.name));
      row.append(nm, meta, b);
      return row;
    });
    $('lbFiles').replaceChildren(...(rows.length ? rows : [Object.assign(document.createElement('div'), { className: 'muted', textContent: 'Henüz yedek yok.' })]));
  }

  async function backupNow(force) {
    const out = $('lbResult');
    out.hidden = false; out.className = 'result'; out.textContent = 'Yedekleniyor…';
    if (force) await area().remove('wlt_bk_fresh');
    const r = await LB().save('elle', force);
    if (r && r.ok) out.textContent = `✓ Yedeklendi: ${r.path} (${fmtBytes(r.bytes)})`;
    else showErr(out, (r && r.error) || 'yedeklenemedi');
    renderLocal();
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const m = chrome.runtime.getManifest();
    $('ver').textContent = `Sürüm ${m.version_name || m.version}`;
    $('export').addEventListener('click', onExport);
    $('importBtn').addEventListener('click', () => $('importFile').click());
    $('importFile').addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; if (f) onImportFile(f); e.target.value = ''; });
    $('lbNow').addEventListener('click', () => backupNow(false));
    $('lbForce').addEventListener('click', () => backupNow(true));
    $('lbRestoreLatest').addEventListener('click', () => restoreFrom('veri-son.json'));
    $('lbStartFresh').addEventListener('click', async () => { await area().remove('wlt_bk_fresh'); renderLocal(); });
    $('lbCopy').addEventListener('click', () => { navigator.clipboard.writeText($('lbCmd').textContent).then(() => { $('lbCopy').textContent = '✓ Kopyalandı'; }); });
    await initPrefs();
    renderStats();
    renderLocal();
  });
})();
