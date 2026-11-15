(function () {
  'use strict';
  const WLT = globalThis.WLT;
  const $ = (id) => document.getElementById(id);
  const LIST_URL = 'https://www.amazon.com.tr/hz/wishlist/ls';
  const KIND_ICON = { move: '➡️', undo: '↩️' };
  const STATUS_ICON = { success: '✅', error: '❌', skipped: '⏭' };

  let pingInfo = null;   // WLT_PING yanıtı ya da null
  let activeTab = null;
  let currentTab = 'ops';

  // ---------- yardımcılar ----------
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function fmtDate(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function relTime(iso) {
    const t = new Date(iso).getTime();
    if (!iso || isNaN(t)) return '';
    const diff = Date.now() - t;
    if (diff < 60000) return 'az önce';
    const min = Math.floor(diff / 60000);
    if (min < 60) return min + ' dk önce';
    const hr = Math.floor(min / 60);
    const now = new Date();
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (t >= startToday && hr < 24) return hr + ' saat önce';
    if (t >= startToday - 86400000 && t < startToday) return 'dün';
    return fmtDate(iso);
  }
  function shortId(id) { return String(id || '').slice(0, 8); }
  function norm(s) { return String(s == null ? '' : s).toLocaleLowerCase('tr'); }
  function notice(msg) {
    const n = $('wlt-notice');
    n.textContent = msg;
    n.hidden = !msg;
  }
  async function sendToTab(msg) {
    if (!activeTab || activeTab.id == null) throw new Error('Sekme yok');
    return chrome.tabs.sendMessage(activeTab.id, msg);
  }
  async function findWishlistTab() {
    // Günlük sekmesinde de geri alma için herhangi bir wishlist sekmesi yeter.
    if (pingInfo) return activeTab;
    try {
      const tabs = await chrome.tabs.query({ url: 'https://www.amazon.com.tr/hz/wishlist/*' });
      for (const t of tabs) {
        try {
          const r = await chrome.tabs.sendMessage(t.id, { type: 'WLT_PING' });
          if (r && r.ok) return t;
        } catch (_) { /* sonraki */ }
      }
    } catch (_) { /* yok say */ }
    return null;
  }

  // ---------- sekmeler ----------
  function showTab(name) {
    currentTab = name;
    for (const b of document.querySelectorAll('.wlt-tab')) {
      const on = b.dataset.tab === name;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', String(on));
    }
    $('wlt-pane-ops').hidden = name !== 'ops';
    $('wlt-pane-log').hidden = name !== 'log';
    if (name === 'log') renderLog();
  }

  // ---------- İşlemler ----------
  async function initOps() {
    const status = $('wlt-status');
    status.hidden = false;
    status.textContent = 'Bakıyorum…';
    pingInfo = null;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      activeTab = tab || null;
      if (tab && tab.url && tab.url.startsWith('https://www.amazon.com.tr/hz/wishlist/')) {
        try {
          const r = await chrome.tabs.sendMessage(tab.id, { type: 'WLT_PING' });
          if (r && r.ok) pingInfo = r;
        } catch (_) { /* içerik betiği yok */ }
      }
    } catch (_) { /* yok say */ }

    if (pingInfo) {
      status.textContent = '';
      status.append('Bağlandım. Açık liste: ');
      status.append(el('strong', null, pingInfo.listName || '(adsız)'));
      if (pingInfo.busy) status.append(' · şu an bir işlem sürüyor.');
    } else {
      status.textContent = '';
      status.append(el('div', null, 'Önce Amazon\'da bir istek listesi sayfası aç.'));
      const a = el('a', null, 'Amazon istek listelerine git');
      a.href = LIST_URL;
      a.addEventListener('click', (e) => { e.preventDefault(); chrome.tabs.create({ url: LIST_URL }); });
      status.append(a);
      status.append(el('div', 'wlt-muted', 'Sayfa zaten açıksa yenilemen gerekebilir (eklenti sonradan yüklendiyse).'));
    }
    $('wlt-backup').disabled = !pingInfo;
    $('wlt-undo').disabled = !pingInfo;

    const s = await WLT.store.getSettings();
    $('wlt-opt-debug').checked = !!s.debug;
    renderSummary(s);
  }

  function renderLastBackup(s) {
    const v = $('wlt-sum-backup');
    if (s.lastBackupAt) {
      v.textContent = relTime(s.lastBackupAt);
      v.title = fmtDate(s.lastBackupAt) + (s.lastBackupFile ? ' (' + s.lastBackupFile + ')' : '');
      v.classList.remove('wlt-dim');
    } else {
      v.textContent = 'Henüz yok, hadi yedekleyelim!';
      v.title = '';
      v.classList.add('wlt-dim');
    }
  }

  async function renderLastOp() {
    const v = $('wlt-sum-last');
    let batches = [];
    try { batches = await WLT.store.getBatches(); } catch (_) { /* yok say */ }
    const b = batches[0];
    v.textContent = '';
    v.classList.toggle('wlt-dim', !b);
    if (!b) { v.textContent = 'Henüz işlem yok'; v.title = ''; return; }
    const first = b.entries && b.entries[0];
    const label = b.type === 'undo'
      ? '↩️ ' + ((b.source && b.source.name) || '?') + ' → ' + ((b.target && b.target.name) || '?')
      : ((first && first.title) ? first.title + ' → ' : '') + ((b.target && b.target.name) || '?');
    const txt = el('span', 'wlt-sum-text', label);
    v.append(txt);
    v.append(el('span', 'wlt-ok', ' · ✅' + b.counts.success));
    if (b.counts.error) v.append(el('span', 'wlt-err', ' ❌' + b.counts.error));
    if (b.counts.skipped) v.append(el('span', 'wlt-skip', ' ⏭' + b.counts.skipped));
    v.append(el('div', 'wlt-sum-when', relTime(b.ts)));
    v.title = fmtDate(b.ts);
  }

  function renderSummary(s) {
    renderLastBackup(s);
    return renderLastOp();
  }

  async function onBackup() {
    notice('');
    try {
      const r = await sendToTab({ type: 'WLT_BACKUP' });
      if (r && r.ok) notice('Yedek sayfada başladı, ilerlemeyi oradan izle.');
      else notice('Yedek başlatılamadı. Sayfayı yenileyip tekrar dene.');
    } catch (_) {
      notice('Sayfaya ulaşamadım. Sayfayı yenileyip tekrar dene.');
    }
  }

  async function onUndoLast() {
    notice('');
    const batch = await WLT.store.getLastUndoableBatch();
    if (!batch) { notice('Geri alınacak bir taşıma yok.'); return; }
    const n = batch.counts.success;
    const summary = n + ' ürün: "' + batch.target.name + '" → "' + batch.source.name + '" listesine geri taşınacak (' + fmtDate(batch.ts) + ').';
    try {
      const r = await sendToTab({ type: 'WLT_UNDO', batchId: batch.batchId });
      if (r && r.ok) notice(summary + ' Asıl onay Amazon sayfasında istenecek.');
      else notice('Geri alma başlatılamadı. Sayfayı yenileyip tekrar dene.');
    } catch (_) {
      notice('Sayfaya ulaşamadım. Sayfayı yenileyip tekrar dene.');
    }
  }

  // ---------- Günlük ----------
  function dateCutoff() {
    const v = $('wlt-f-date').value;
    if (v === 'all') return 0;
    const now = new Date();
    if (v === 'today') return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return now.getTime() - Number(v) * 86400000;
  }

  function entryMatches(e, status, q) {
    if (status !== 'all' && e.status !== status) return false;
    if (!q) return true;
    return [e.title, e.asin, e.source && e.source.name, e.target && e.target.name].some((x) => norm(x).includes(q));
  }

  async function renderLog() {
    const root = $('wlt-batches');
    const [batches, wTab] = await Promise.all([WLT.store.getBatches(), findWishlistTab()]);
    const canUndo = !!wTab;
    $('wlt-undo-hint').hidden = canUndo;

    const cutoff = dateCutoff();
    const status = $('wlt-f-status').value;
    const q = norm($('wlt-f-search').value.trim());

    root.textContent = '';
    if (!batches.length) {
      root.append(el('div', 'wlt-empty', 'Burası şimdilik bomboş 🍃 İlk taşımanı yaptığında kayıtlar burada görünecek.'));
      return;
    }
    let shown = 0;
    for (const b of batches) {
      if (new Date(b.ts).getTime() < cutoff) continue;
      const entries = b.entries.filter((e) => entryMatches(e, status, q));
      if (!entries.length) continue;
      shown++;
      root.append(buildCard(b, entries, canUndo));
    }
    if (!shown) root.append(el('div', 'wlt-empty', 'Bu filtrelere uyan kayıt yok.'));
  }

  function buildCard(b, entries, canUndo) {
    const card = el('details', 'wlt-card');
    const sum = el('summary');
    const top = el('div', 'wlt-card-top');
    const kind = el('span', 'wlt-kind');
    kind.append(el('span', 'wlt-kind-ico', KIND_ICON[b.type] || '➡️'), document.createTextNode(' ' + (b.type === 'undo' ? 'Geri alma' : 'Taşıma')));
    const when = el('span', 'wlt-when', relTime(b.ts));
    when.title = fmtDate(b.ts);
    top.append(kind, when);
    sum.append(top);
    sum.append(el('div', 'wlt-route', (b.source && b.source.name) + ' → ' + (b.target && b.target.name)));
    if (b.type === 'undo' && b.undoOf) sum.append(el('div', 'wlt-tag', '↩ ' + shortId(b.undoOf) + ' işleminin geri alması'));
    const c = el('div', 'wlt-counts');
    const badge = (cls, n, ico) => el('span', 'wlt-badge ' + cls + (n ? '' : ' is-zero'), ico + ' ' + n);
    c.append(badge('wlt-ok', b.counts.success, '✅'), badge('wlt-err', b.counts.error, '❌'), badge('wlt-skip', b.counts.skipped, '⏭'));
    sum.append(c);
    card.append(sum);

    const items = el('div', 'wlt-items');
    for (const e of entries) {
      const row = el('div', 'wlt-item');
      row.append(el('div', 'wlt-item-title', (STATUS_ICON[e.status] || '') + ' ' + (e.title || '(başlıksız)')));
      row.append(el('div', 'wlt-item-meta', 'ASIN: ' + (e.asin || '—')));
      if (e.error) row.append(el('div', 'wlt-item-error', e.error));
      items.append(row);
    }
    card.append(items);

    if (b.type === 'move' && b.counts.success > 0) {
      const act = el('div', 'wlt-card-actions');
      const btn = el('button', 'wlt-btn wlt-small', 'Bu işlemi geri al');
      btn.disabled = !canUndo;
      if (!canUndo) btn.title = 'Önce bir Amazon istek listesi sayfası aç';
      btn.addEventListener('click', async () => {
        const t = await findWishlistTab();
        if (!t) { btn.disabled = true; return; }
        try {
          const r = await chrome.tabs.sendMessage(t.id, { type: 'WLT_UNDO', batchId: b.batchId });
          btn.textContent = r && r.ok ? 'Onay Amazon sayfasında isteniyor' : 'Başlatılamadı, sayfayı yenile';
        } catch (_) {
          btn.textContent = 'Sayfaya ulaşamadım, sayfayı yenile';
        }
        btn.disabled = true;
      });
      act.append(btn);
      card.append(act);
    }
    return card;
  }

  async function onClear() {
    if (!confirm('Günlüğün tamamı silinecek, geri getirilemez. Emin misin?')) return;
    await WLT.store.clearLog();
    renderLog();
  }

  // ---------- başlangıç ----------
  document.addEventListener('DOMContentLoaded', async () => {
    for (const b of document.querySelectorAll('.wlt-tab')) b.addEventListener('click', () => showTab(b.dataset.tab));
    $('wlt-backup').addEventListener('click', onBackup);
    $('wlt-undo').addEventListener('click', onUndoLast);
    $('wlt-opt-debug').addEventListener('change', (e) => WLT.store.setSettings({ debug: e.target.checked }));
    for (const id of ['wlt-f-date', 'wlt-f-status']) $(id).addEventListener('change', renderLog);
    $('wlt-f-search').addEventListener('input', renderLog);
    $('wlt-export').addEventListener('click', () => WLT.store.exportLog());
    $('wlt-clear').addEventListener('click', onClear);

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.wlt_log) { renderLastOp(); if (currentTab === 'log') renderLog(); }
      if (Object.keys(changes).some(WLT.store.isSettingsKey)) WLT.store.getSettings().then(renderLastBackup);
    });

    await initOps();
  });
})();
