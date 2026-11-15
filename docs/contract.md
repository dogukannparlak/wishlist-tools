# Modül sözleşmesi (tüm modüller buna uyar)

Vanilla JS, build yok, bağımlılık yok. Tüm content script'ler aynı isolated world'de çalışır ve tek global ad alanını paylaşır: `globalThis.WLT`. Her dosya IIFE + `'use strict'` ile yazılır, `WLT.<modül>`'e ekler. ES module yok.

Yükleme sırası (manifest): `selectors.js` → `lib/util.js` → `lib/storage.js` → `lib/backup.js` → `content/mover.js` → `content/undo.js` → `content.js`. Popup: `selectors.js`, `lib/util.js`, `lib/storage.js`, `popup/popup.js`. **storage.js ve util.js Amazon DOM'una bağımlı olmamalı** (popup'ta da çalışır).

## Kesin kurallar (her modül)
1. Ürün/liste SİLME yok. `WLT.SEL.FORBIDDEN` seçicilerine asla tıklama, "Kaldır"a dokunma. Kod `delete-button` ya da `deleteItem` içeren hiçbir şeye `.click()` yapmaz.
2. Dış sunucuya istek yok. Yalnız aynı origin `fetch` (`https://www.amazon.com.tr/hz/wishlist/...`), yalnız GET, yalnız okuma (yedek için). Taşıma her zaman UI otomasyonuyla (Amazon'un kendi "Taşı" arayüzü).
3. `document.cookie`, token, şifre okuma/saklama yok. `sessionId`, CSRF gibi değerler saklanmaz/loglanmaz.
4. Ardışık taşıma işlemleri arasında `await WLT.util.randomDelay()` (800–1500 ms) şart. Yedekteki fetch'ler arasında da.
5. Arayüz metinleri Türkçe, samimi ton ("Hadi taşıyalım", "Bir şeyler ters gitti, ama kaldığın yerden devam edebilirsin").
6. Debug log yalnız `WLT.util.debug(...)` ile (ayar açıksa console'a yazar).
7. Tüm DOM öğelerimiz `wlt-` önekli class/id kullanır. Amazon CSS'ini bozma.

## lib/util.js → `WLT.util`
- `sleep(ms)`, `randomDelay(min=800, max=1500)` → Promise
- `waitFor(predicateOrSelector, {timeout=10000, interval=100, root=document})` → Promise<Element|truthy>, zaman aşımında reject(Error('timeout'))
- `uuid()` → batchId için (crypto.randomUUID varsa onu kullan)
- `nowIso()`
- `fileStamp(date=new Date())` → `YYYY-MM-DD-HHmm` (yerel saat)
- `downloadJson(filename, obj)` → Blob + `<a download>` ile indirir (downloads izni yok)
- `parseTrDate(raw)` → "14 Kasım 2026 tarihinde eklendi" → "2026-11-14" ya da null (Türkçe ay adları)
- `debug(...args)` → `WLT.util.debugEnabled` true ise `console.log('[WLT]', ...)`. storage.js ayarları yükleyince bu bayrağı günceller.
- `escapeHtml(s)`

## lib/storage.js → `WLT.store` (chrome.storage.local)
Anahtarlar: `wlt_settings`, `wlt_log`, `wlt_job`.

Ayarlar `wlt_settings` (varsayılanlar): `{ debug: false, dryRun: false, lastBackupAt: null, lastBackupFile: null }`
- `getSettings()`, `setSettings(patch)` (merge; debug değişince `WLT.util.debugEnabled` güncellenir), `onSettingsChanged(cb)`

Günlük `wlt_log` = kayıt dizisi (eskiden yeniye). En fazla **5000** kayıt; aşınca en eskiler atılır.
```js
LogEntry = {
  id: string,            // uuid
  ts: string,            // ISO
  batchId: string,
  type: 'move' | 'undo',
  undoOf: string | null, // type==='undo' ise geri alınan batchId
  itemId: string,        // işlem anındaki liste-içi ID
  asin: string | null,
  itemExternalId: string | null,
  title: string,
  source: { id: string, name: string },
  target: { id: string, name: string },
  status: 'success' | 'error' | 'skipped',
  error: string | null
}
```
Dry-run işlemleri GÜNLÜĞE YAZILMAZ (yalnız ekranda gösterilir).
- `appendLog(entries[])`, `getLog()`, `clearLog()`, `exportLog()` (→ `{schemaVersion:1, exportedAt, entries}` indirir, dosya `wishlist-log-YYYY-MM-DD-HHmm.json`)
- `getBatches()` → batch özetleri, yeniden eskiye: `{ batchId, type, undoOf, ts (ilk kayıt), source, target, counts:{success,error,skipped}, entries }`
- `getLastUndoableBatch()` → en yeni `type==='move'` ve `success>0` olan, henüz tamamen geri alınmamış batch (bir batch'in geri alındığı `undoOf` ile anlaşılır; geri alma kendisi geri alınabilir değil — basit tut)

Yarım iş `wlt_job` (tek iş, devam ettirilebilir):
```js
Job = {
  batchId, type: 'move'|'undo', undoOf: string|null, dryRun: boolean,
  source: {id,name},  // ürünlerin ŞU AN bulunduğu liste (işin yapılacağı sayfa)
  target: {id,name},
  createdAt,
  items: [{ itemId: string|null, asin, itemExternalId, title, status: 'pending'|'success'|'error'|'skipped', error: string|null }]
}
```
- `getJob()`, `setJob(job)`, `updateJobItem(index, patch)`, `clearJob()`

## lib/backup.js → `WLT.backup`
- `run({ lists?, onProgress? })` → Promise<backupObject>. Liste sayfasında çalışır; `lists` verilmezse `WLT.dom.myLists()`.
  Her liste: `fetch('/hz/wishlist/ls/<id>')` → `#endOfListMarker` gelene ya da `showMoreUrl` bitene kadar sayfalar. Her fetch arasında `randomDelay()`. Ürünleri `WLT.dom.readItem(li, doc)` ile okur, `itemId` ile tekrarsızlaştırır.
  Doğrulama: `complete = endMarkerReached || emptyList`; tekrar eden itemId sayısı; parti toplamı. Doğrulanamayan liste varsa `verification.warnings`'e yazar, yedeği yine indirir ama kullanıcıya uyarı döner.
  Bitince `downloadJson('wishlist-backup-'+fileStamp()+'.json', obj)` ve `setSettings({lastBackupAt, lastBackupFile})`.
- `onProgress({ listIndex, listCount, listName, itemsSoFar })`
```js
Backup = {
  schemaVersion: 1,
  exportedAt: ISO,
  source: 'https://www.amazon.com.tr',
  tool: { name: 'wishlist-tools', version },  // chrome.runtime.getManifest().version
  lists: [{
    id, name, url: '/hz/wishlist/ls/<id>',
    itemCount, complete: boolean, pagesFetched,
    items: [{ itemId, asin, itemExternalId, title, url,
              price: { value, display, currency: 'TRY' },
              addedDate: { raw, iso },
              comment, requested, purchased, priority }]
  }],
  verification: { listCount, totalItems, allComplete: boolean, warnings: [string] }
}
```

## content/mover.js → `WLT.mover`
- `moveItemViaUI(li, destListId)` → Promise<void>, hata varsa throw. Adımlar: `WLT.SEL.moveButtonClickable(itemId)` tıkla → `waitFor(moveTargetRow(itemId, dest))` → satırın `closest(moveTargetRowClickableAncestor)`'una tıkla → başarı sinyalini bekle (satırın DOM'dan çıkması/gizlenmesi ya da `#itemAlert_<id>` metni; ikisi de yoksa 8 sn sonra hata). Başarı sinyali seçicileri tek yerde (`WLT.mover.SUCCESS_CHECK`) olsun, ilk gerçek testte kalibre edilecek. Popover açık kalırsa kapat.
- `findItemRow({ itemId, asin })` → önce itemId, yoksa ASIN eşleşmesi (`WLT.dom.asinOf`). Yoksa `ensureLoaded`: sayfanın sonuna kaydırıp yeni `li` gelmesini bekleyerek `#endOfListMarker`'a kadar dener; bulamazsa null.
- `runJob(job, { onProgress, onItemDone })` → genel motor (taşıma ve geri alma ortak): `wlt_job`'a yazar, her `pending` ürün için: satırı bul (yoksa `skipped`, "Ürün bu listede bulunamadı"), dryRun ise taşımadan `success` sayıp ekranda göster (günlüğe yazma, wlt_job'a yazma), değilse `moveItemViaUI`; sonucu `updateJobItem` + `appendLog`. Ürünler arası `randomDelay()`. İptal: `WLT.mover.cancel()`. Bitince `clearJob()`; özet döndürür `{success, error, skipped, items}`.
  Sayfa yenilenirse iş `wlt_job`'da kalır → content.js "Yarım kalan iş var" bandı gösterir, kullanıcı "Devam et" derse `runJob(job)` kaldığı yerden (yalnız `pending` olanlar) devam eder. Hata alan ürünler "Hatalıları tekrar dene" ile `pending`'e çekilebilir.
- `currentPageMatches(job)` → `WLT.dom.currentListId() === job.source.id`

## content/undo.js → `WLT.undo`
- `buildUndoJob(batch)` → Job: `type:'undo'`, `undoOf: batch.batchId`, `source = batch.target`, `target = batch.source`, items = batch'teki `status==='success'` kayıtlar (itemId null olabilir; ASIN ile bulunur).
- `start(batchId, { dryRun })`: batch'i storage'dan alır, özet modalı gösterir ("X ürün 'B' listesinden 'A' listesine geri taşınacak"), onaylanırsa job'u `setJob` ile kaydeder; açık sayfa `job.source.id` değilse `location.href = '/hz/wishlist/ls/' + job.source.id` ile o listeye gider (content.js yüklenince job'u görüp otomatik devam eder, çünkü `job.autoStart = true`). Aynı sayfadaysa `WLT.mover.runJob`.
- Ürün hedef listede yoksa → `skipped` (log'a da `skipped` + açıklama). Diğerleri devam eder.

## content.js → arayüz
> UI v2 ile güncellendi: dry-run anahtarı yerine "Önizle" butonu, `<select>` yerine aranabilir combobox, alt sabit çubuk. Ayrıntı: docs/ui-v2.md.

- Onay kutuları, araç çubuğu (`Tümünü seç`, `Seçimi temizle`, `N seçili`, arama kutusu + "Eşleşenleri seç", hedef liste `<select>` (açık liste hariç), `Dry-run` anahtarı, `Seçilenleri taşı`, `Tüm listeleri yedekle`), ilerleme çubuğu, sonuç paneli (taşınan/taşınamayan/atlanan listesi).
- MutationObserver: `#g-items`'a eklenen yeni `li[data-itemid]`'lere onay kutusu ekler.
- Onay modalı: "X ürün, 'A' listesinden 'B' listesine taşınacak" (+ dry-run ise "Kuru çalıştırma: hiçbir şey taşınmayacak").
- Yedek kapısı: gerçek taşımadan önce `lastBackupAt` yoksa modal: "Önce yedek alalım mı?" → [Yedekle ve devam et] [Bu sefer yedeksiz devam et] [Vazgeç]. Yedeksiz devam yalnız açık seçimle.
- Sayfa yüklenince `wlt_job` varsa: `currentPageMatches` ve `autoStart` → otomatik devam; eşleşiyorsa ama autoStart yoksa bant: "Yarım kalan iş var (X/Y). [Devam et] [Hatalıları tekrar dene] [Vazgeç]"; eşleşmiyorsa bant: "Yarım kalan iş '<ad>' listesinde. [Oraya git] [Vazgeç]".
- Popup mesajları (`chrome.runtime.onMessage`):
  - `{type:'WLT_PING'}` → `{ok:true, listId, listName, lists, busy}`
  - `{type:'WLT_BACKUP'}` → yedeği başlatır, `{ok:true}` hemen döner (ilerlemeyi sayfada gösterir)
  - `{type:'WLT_UNDO', batchId}` → `WLT.undo.start(batchId, {dryRun: false})`, `{ok:true}` (önizleme sayfadaki "Önizle" butonuyla)
- Modallar sayfa içinde (popup kapanabildiği için onaylar sayfada istenir).

## popup/ → `popup.html`, `popup.js`, `popup.css`
- Sekmeler: **İşlemler** ve **Günlük**.
- İşlemler: aktif sekme wishlist sayfası mı (`chrome.tabs.query` + `WLT_PING`) → değilse "Önce Amazon'da bir istek listesi sayfası aç" + link. Butonlar: `Tüm listeleri yedekle` (WLT_BACKUP), `Son taşımayı geri al` (`getLastUndoableBatch` → WLT_UNDO), son yedek zamanı, ayarlar: Dry-run varsayılanı, Debug modu.
- Günlük: batch'ler kart halinde (tarih, tür taşıma/geri alma, A → B, ✅/❌/⏭ sayıları, açılınca ürün satırları + hata mesajı), filtreler: tarih aralığı (bugün/7 gün/30 gün/tümü), durum (tümü/başarılı/hatalı/atlandı), arama (başlık/ASIN/liste adı). Her taşıma batch'inde "Bu işlemi geri al" (WLT_UNDO). `Günlüğü JSON olarak indir`, `Günlüğü temizle` (confirm ile).
- Popup genişliği ~380px, sade, Türkçe.
