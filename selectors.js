// Amazon.com.tr istek listesi seçicileri — TEK KAYNAK.
// Amazon arayüzü değişirse yalnız bu dosyayı güncelle.
// Keşif tarihi: 2026-11-15 (bkz. docs/amazon-dom.md)
(function () {
  'use strict';
  const WLT = (globalThis.WLT = globalThis.WLT || {});

  WLT.SEL = {
    // --- Liste sayfası genel ---
    currentListIdInput: '#listId',            // value = açık listenin ID'si
    currentListName: '#profile-list-name',    // açık listenin adı
    itemsContainer: '#g-items',               // <ul>, ürün <li>'leri burada
    itemRow: 'li[data-itemid]',               // her ürün satırı (data-itemid, data-id=listeId, data-price)
    showMoreUrlInput: 'input[name="showMoreUrl"]', // sonraki sayfa URL'si (/hz/wishlist/slv/items?...)
    endOfListMarker: '#endOfListMarker',      // varsa liste sonuna gelindi
    emptyListSection: '#no-items-section',    // boş liste mesajı

    // --- "Listelerim" kenar menüsü ---
    myListLinks: '[id^="wl-list-link-"]',     // id = "wl-list-link-<LISTID>", innerText ilk satır = ad
    myListLinkIdPrefix: 'wl-list-link-',

    // --- Ürün satırı içi (itemId ile) ---
    itemName: (id) => `#itemName_${id}`,      // title attr = tam başlık, href = ürün linki
    itemAddedDate: (id) => `#itemAddedDate_${id}`, // "14 Kasım 2026 tarihinde eklendi"
    itemComment: (id) => `#itemComment_${id}`,     // kullanıcı notu
    itemRequested: (id) => `#itemRequested_${id}`,
    itemPurchased: (id) => `#itemPurchased_${id}`,
    itemPriority: (id) => `#itemPriority_${id}`,
    itemPriceOffscreen: '.a-price .a-offscreen',   // "174,90 TL" (li içinde ara)
    itemAlert: (id) => `#itemAlert_${id}`,          // taşıma sonrası uyarı/başarı mesajı buraya gelebilir
    itemAction: (id) => `#itemAction_${id}`,        // butonların bulunduğu alan
    // li[data-reposition-action-params] JSON: { itemExternalId: "ASIN:B0D95R2PXM|<merchant>" }
    repositionParamsAttr: 'data-reposition-action-params',

    // --- Taşı arayüzü (UI otomasyonu) ---
    moveButton: (id) => `#move-to-list-button-${id}`, // tıklayınca popover açılır
    moveButtonClickable: (id) => `#move-to-list-button-${id} .a-button-text, #move-to-list-button-${id} a, #move-to-list-button-${id} input`,
    // popover satırı: tıklamak TAŞIMAYI HEMEN YAPAR (onay yok)
    moveTargetRow: (id, destListId) => `#regItemMove_${id}_${destListId}`,
    moveTargetRowClickableAncestor: '[data-action="move-to-list-on-select"]',
    popoverCloseButton: '.a-popover [data-action="a-popover-close"]',
    // Liste başlığındaki "⋯" menüsü (Listeyi yönet / Listeyi yazdır). "Toplu düzenle" buraya eklenir.
    listOverflowTrigger: '#overflow-menu-popover-trigger',
    listOverflowMenu: '#overflow-menu-popover-container',
    // Taşıma sonrası satır içi kutular (2026-11-15 gerçek testte görüldü):
    // başarı: "<Hedef> hedefine taşındı" + #itemMovedTo_*
    moveSuccessAlert: '.a-alert-inline-success',
    // 2026-11-16: "Ögenin yeri değiştirilemiyor" uyarısı `.a-alert-warning` (inline DEĞİL); gizli varsayılan hata kutusu `.a-hidden`.
    moveErrorAlert: '.a-alert-inline-error, .a-alert-inline-warning, .a-alert-warning, .a-alert-error:not(.a-hidden)',

    // --- ASLA DOKUNULMAYACAKLAR (yalnız kontrol/test için) ---
    FORBIDDEN: ['[id^="delete-button-"]', '[data-action*="delete"]', '[name="submit.deleteItem"]'],
  };

  // Yardımcılar: seçiciyle veri okuma
  WLT.dom = {
    currentListId(doc = document) {
      return doc.querySelector(WLT.SEL.currentListIdInput)?.value || null;
    },
    currentListName(doc = document) {
      return doc.querySelector(WLT.SEL.currentListName)?.textContent.trim() || null;
    },
    // Listelerim menüsünden {id, name} dizisi
    myLists(doc = document) {
      return [...doc.querySelectorAll(WLT.SEL.myListLinks)].map((a) => ({
        id: a.id.slice(WLT.SEL.myListLinkIdPrefix.length),
        name: (a.innerText || a.textContent || '').trim().split('\n')[0].trim(),
      })).filter((l) => l.id);
    },
    // "ASIN:B0D95R2PXM|A33..." -> { asin, itemExternalId }
    asinOf(li) {
      try {
        const p = JSON.parse(li.getAttribute(WLT.SEL.repositionParamsAttr) || '{}');
        const ext = p.itemExternalId || '';
        const m = ext.match(/ASIN:([A-Z0-9]{10})/);
        return { asin: m ? m[1] : null, itemExternalId: ext || null };
      } catch (_) {
        return { asin: null, itemExternalId: null };
      }
    },
    // Ürün satırından okunabilir kayıt (canlı sayfa ya da fetch ile parse edilmiş doc)
    readItem(li, doc = document) {
      const id = li.dataset.itemid;
      const q = (s) => li.querySelector(s) || doc.querySelector(s);
      const nameEl = q(WLT.SEL.itemName(id));
      const { asin, itemExternalId } = WLT.dom.asinOf(li);
      const priceNum = parseFloat(li.dataset.price);
      return {
        itemId: id,
        asin,
        itemExternalId,
        title: (nameEl?.getAttribute('title') || nameEl?.textContent || '').trim(),
        url: nameEl?.getAttribute('href') ? new URL(nameEl.getAttribute('href'), 'https://www.amazon.com.tr').pathname : null,
        price: {
          value: Number.isFinite(priceNum) ? priceNum : null,
          display: li.querySelector(WLT.SEL.itemPriceOffscreen)?.textContent.trim() || null,
          currency: 'TRY',
        },
        addedDateRaw: q(WLT.SEL.itemAddedDate(id))?.textContent.trim() || null,
        comment: q(WLT.SEL.itemComment(id))?.textContent.trim() || '',
        requested: q(WLT.SEL.itemRequested(id))?.textContent.trim() || null,
        purchased: q(WLT.SEL.itemPurchased(id))?.textContent.trim() || null,
        priority: q(WLT.SEL.itemPriority(id))?.textContent.trim() || null,
      };
    },
  };
})();
