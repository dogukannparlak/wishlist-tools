# Amazon.com.tr istek listesi DOM notları

Keşif: 2026-11-15, oturum açık Chrome, yalnız okuma. Seçicilerin kodu: `selectors.js`.

## Liste sayfası
- URL: `/hz/wishlist/ls/<LISTID>`. `/hz/wishlist/ls` en son/varsayılan listeyi açar.
- Açık liste: `#listId` (value), ad `#profile-list-name`.
- Ürünler: `ul#g-items > li[data-itemid]`.
  - `data-itemid` = liste-içi ürün ID'si (ör. `I2RK5HPXPTLXRX`). **Liste değişince bu ID büyük olasılıkla değişir** → geri almada ürünü ASIN ile bul.
  - `data-id` = liste ID'si. `data-price` = sayı ya da fiyat yoksa `-Infinity`.
  - `data-reposition-action-params` JSON → `itemExternalId: "ASIN:<ASIN>|<merchant>"`.
  - Alt öğe ID'leri: `itemName_<id>` (title attr = tam başlık), `itemAddedDate_<id>` ("14 Kasım 2026 tarihinde eklendi"), `itemComment_<id>`, `itemRequested_<id>`, `itemPurchased_<id>`, `itemPriority_<id>`, `itemAlert_<id>`, `itemAction_<id>`.
  - Fiyat metni: `li .a-price .a-offscreen` ("174,90 TL").
- Boş liste: `#no-items-section` ("Bu Liste boş.").

## Lazy-load / sayfalama
- İlk HTML'de en fazla 10 ürün gelir.
- `input[name=showMoreUrl]` → `/hz/wishlist/slv/items?filter=…&paginationToken=…&itemsLayout=…&sort=…&type=…&lid=…`. Bu URL `fetch` edilince sonraki 10 ürün + yeni `showMoreUrl` içeren HTML döner.
- `#endOfListMarker` varsa liste bitti. Boş listede marker yok (`#no-items-section` var).
- Sayfada toplam ürün sayısı yazan güvenilir bir alan bulunamadı (`#viewItemCount` = o partideki sayı). Doğrulama: marker'a ulaşıldı + itemId tekrarsız + parti toplamları.
- Test: "Hobi" listesi 5 partide 46 ürün, marker'a ulaşıldı.
- Canlı sayfada Amazon kaydırdıkça aynı `#g-items` içine yeni `li` ekler → MutationObserver.

## Listelerim menüsü
- `[id^="wl-list-link-"]` (id = `wl-list-link-<LISTID>`); innerText ilk satır = ad, sonraki satırlar "Geçerli Liste", "Özel".
- 2026-11-15'te 24 liste vardı; menü hepsini gösterdi.

## Taşı akışı (UI otomasyonu)
1. `#move-to-list-button-<itemId>` (span.a-button-dropdown) → içindeki tıklanabilir öğeye `.click()`.
2. Popover açılır (`.a-popover`, ör. `#a-popover-1`), içerik ajax ile gelebilir → bekle.
3. Satırlar: `span[data-action="move-to-list-on-select"]` > `#regItemMove_<itemId>_<HEDEFLISTID>`. Kaynak liste satırlarda yok (23 satır / 24 liste).
4. **Satıra tıklamak taşımayı HEMEN yapar; ek onay yok.** Parametreler: itemId, sourceRegId, destRegId, srcItemExternalId, sessionId (ajax ile Amazon'un kendi kodu gönderir).
5. Başarı sinyali: (kalibre edilecek, ilk gerçek testte) satırın kaldırılması/gizlenmesi ya da `#itemAlert_<id>` içinde mesaj.

## Asla dokunulmayacak
- `#delete-button-<itemId>` ("Kaldır") ve `data-action` içinde `delete` geçen her şey.

## Gerçek taşıma testi (2026-11-15)
- Hoparlör (1 ürün) → Beğendiklerim. Amazon'un kendi istekleri: `GET /hz/wishlist/movetolist/?listId&itemId&itemExternalId&asin&listType` (popover içeriği) ve `POST /hz/wishlist/moveitem` (taşıma). Eklenti bunları kendisi göndermez, yalnız arayüzü tıklar.
- Başarı: satır içeriği `.a-alert-inline-success` kutusuyla değişir ("Beğendiklerim hedefine taşındı") + `#itemMovedTo_*`; satır DOM'da kalır.
- Hedef listede ürünün `itemId`'si DEĞİŞTİ (`I2RK5HPXPTLXRX` → `I27Q1U1LH127RY`); ASIN aynı. Geri alma ASIN ile eşleştirir.
- Geri alma testi: Beğendiklerim → Hoparlör başarılı; ürün Hoparlör'de eski `itemId`'siyle (`I2RK5HPXPTLXRX`) geri göründü, Beğendiklerim boş.
- 2. tur (sağlamlık düzeltmeleri sonrası, 2026-11-15): taşıma + geri alma yine başarılı; geri alınan satır da `wlt-moved` ile işaretlendi.
- Not: Amazon taşımada "eklenme tarihi"ni sıfırlıyor (22 Haziran → 15 Kasım). Eklenti bunu düzeltemez; orijinal tarih JSON yedekte kalır.
