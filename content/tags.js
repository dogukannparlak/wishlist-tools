// İsteğe bağlı liste etiketi: her listeye bir emoji ve/veya renk. Sol menüde, hedef seçicide
// ve "Tüm listelerim" kartlarında aynı görünür. Etiketsiz liste hiç değişmez.
// Depolama: `wlt_tags` = { listId: { e: '🎮', c: '#C7511F' } } (yalnız yerel).
(function () {
  'use strict';
  const WLT = (globalThis.WLT = globalThis.WLT || {});
  const KEY = 'wlt_tags';
  const COLORS = ['#C7511F', '#B12704', '#C45500', '#067D62', '#007185', '#3F51B5', '#8E44AD', '#565959'];
  const EMOJIS = ['🎮', '📚', '🏠', '👕', '💻', '🎧', '🧸', '🎁', '🍳', '🛠', '💄', '⭐'];
  let tags = {};

  const emit = () => { try { document.dispatchEvent(new CustomEvent('wlt:tags')); } catch (_) { /* yoksay */ } };

  async function load() {
    try { tags = (await chrome.storage.local.get(KEY))[KEY] || {}; } catch (_) { tags = {}; }
    emit();
  }
  try {
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area === 'local' && ch[KEY]) { tags = ch[KEY].newValue || {}; emit(); }
    });
  } catch (_) { /* yoksay */ }

  const get = (id) => (id && tags[id]) || null;

  async function set(id, t) {
    const next = Object.assign({}, tags);
    const clean = t && { e: (t.e || '').trim().slice(0, 8), c: COLORS.includes(t.c) ? t.c : '' };
    if (clean && (clean.e || clean.c)) next[id] = clean; else delete next[id];
    tags = next;
    try { await chrome.storage.local.set({ [KEY]: next }); } catch (_) { /* yoksay */ }
    emit();
  }

  // Küçük işaret: renkli nokta + emoji. Etiket yoksa null.
  function chip(id) {
    if (!(!WLT.prefs || WLT.prefs.get('tagsOn'))) return null;
    const t = get(id);
    if (!t) return null;
    const s = document.createElement('span');
    s.className = 'wlt-tag';
    if (t.c) { s.style.setProperty('--wlt-tag', t.c); s.classList.add('wlt-tag-color'); }
    if (t.e) s.textContent = t.e;
    s.setAttribute('aria-hidden', 'true');
    return s;
  }

  // Düzenleyici: emoji seçenekleri / serbest emoji kutusu + renkler + Kaldır.
  let editor = null;
  function closeEditor() { if (editor) { editor.remove(); editor = null; } }

  function edit(id, name, anchorEl) {
    closeEditor();
    const cur = get(id) || { e: '', c: '' };
    let e = cur.e, c = cur.c;
    const box = document.createElement('div');
    box.className = 'wlt-tag-ed';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', `“${name}” etiketi`);
    const title = document.createElement('div');
    title.className = 'wlt-tag-ed-title';
    title.textContent = `“${name}” etiketi`;
    const prev = document.createElement('div');
    prev.className = 'wlt-tag-ed-prev';
    const paintPrev = () => {
      prev.replaceChildren();
      const s = document.createElement('span');
      s.className = 'wlt-tag' + (c ? ' wlt-tag-color' : '');
      if (c) s.style.setProperty('--wlt-tag', c);
      s.textContent = e;
      prev.append(s, document.createTextNode(' ' + name));
      [...box.querySelectorAll('[data-e]')].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.e === e)));
      [...box.querySelectorAll('[data-c]')].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.c === c)));
      input.value = e;
    };
    const emRow = document.createElement('div');
    emRow.className = 'wlt-tag-ed-row';
    for (const em of EMOJIS) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'wlt-tag-ed-em'; b.dataset.e = em; b.textContent = em;
      b.addEventListener('click', () => { e = e === em ? '' : em; paintPrev(); });
      emRow.append(b);
    }
    const input = document.createElement('input');
    input.type = 'text'; input.className = 'wlt-tag-ed-input'; input.maxLength = 8;
    input.placeholder = 'başka emoji'; input.setAttribute('aria-label', 'Emoji');
    input.addEventListener('input', () => { e = input.value.trim(); paintPrev(); });
    emRow.append(input);
    const colRow = document.createElement('div');
    colRow.className = 'wlt-tag-ed-row';
    for (const col of COLORS) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'wlt-tag-ed-col'; b.dataset.c = col; b.style.background = col;
      b.setAttribute('aria-label', 'Renk ' + col);
      b.addEventListener('click', () => { c = c === col ? '' : col; paintPrev(); });
      colRow.append(b);
    }
    const foot = document.createElement('div');
    foot.className = 'wlt-tag-ed-foot';
    const rm = document.createElement('button');
    rm.type = 'button'; rm.className = 'wlt-tag-ed-btn'; rm.textContent = 'Etiketi kaldır';
    rm.addEventListener('click', () => { set(id, null); closeEditor(); });
    const ok = document.createElement('button');
    ok.type = 'button'; ok.className = 'wlt-tag-ed-btn wlt-tag-ed-ok'; ok.textContent = 'Kaydet';
    ok.addEventListener('click', () => { set(id, { e, c }); closeEditor(); });
    foot.append(rm, ok);
    box.append(title, prev, emRow, colRow, foot);
    box.addEventListener('click', (ev) => { ev.stopPropagation(); });
    box.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') { ev.stopPropagation(); closeEditor(); }
      else if (ev.key === 'Enter' && ev.target === input) ok.click();
    });
    document.body.append(box);
    editor = box;
    paintPrev();
    const r = anchorEl ? anchorEl.getBoundingClientRect() : { left: 20, bottom: 80, top: 80 };
    const w = box.offsetWidth, ht = box.offsetHeight;
    box.style.left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8) + 'px';
    let top = r.bottom + 6;
    if (top + ht > window.innerHeight - 8) top = Math.max(8, r.top - ht - 6);
    box.style.top = top + 'px';
    input.focus();
  }

  document.addEventListener('click', (ev) => { if (editor && !(ev.target instanceof Element && ev.target.closest('.wlt-tag-ed, .wlt-tag-open'))) closeEditor(); });

  document.addEventListener('wlt:prefs', emit);
  WLT.tags = { get, set, chip, edit, load, visible: () => (!WLT.prefs || WLT.prefs.get('tagsOn')) };
  load();
})();
