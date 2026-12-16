# Amazon Wishlist Tool

Amazon.com.tr istek listelerinde **toplu taşıma**, **JSON yedek**, **taşıma günlüğü** ve **geri alma** sunan bir Chrome eklentisi (Manifest V3). Build adımı ve bağımlılığı yok.

[English README](README.en.md)

> **Uyarı:** Bu eklenti Amazon ile bağlantılı değildir, Amazon tarafından onaylanmamıştır. Amazon arayüzünü otomatik tıklar ve listeleri arka planda okur; bu kullanım Amazon'un kullanım koşullarıyla çelişebilir. Kullanım sorumluluğu kullanıcıya aittir. Amazon sayfa yapısını değiştirirse eklenti bozulabilir.

## Güvenlik ilkeleri
- **Hiçbir şey silmez.** "Kaldır" butonuna dokunmaz, liste silmez. Yalnız Amazon'un kendi "Taşı" arayüzünü tıklar (UI otomasyonu).
- Yerel yedek açıksa veriyi yalnız bu bilgisayardaki `native/wlt_host.py`'ye verir; o da yalnız `~/Library/Application Support/wishlist-tools/yedek/` klasörüne yazar (repodaki `yedek` oraya bağlantıdır).
- Şifre, token, cookie okumaz/saklamaz. Dış sunucuya veri göndermez. Günlük ve ayarlar yalnız `chrome.storage.local`'da durur.
- Arayüz yalnız `https://www.amazon.com.tr/hz/wishlist/*` sayfalarında çalışır; diğer Amazon.com.tr sayfalarında yalnız sessiz liste/fiyat yenilemesi (salt okuma) çalışır. İzinler: `storage`, `activeTab`, `nativeMessaging` (yerel yedek için).
- Taşımalar arasında 800–1500 ms rastgele bekler.

## Kurulum
1. Repoyu klonla: `git clone https://github.com/dogukannparlak/amazon-wishlist-tool.git`
2. Chrome'da `chrome://extensions` aç, sağ üstten **Geliştirici modu**nu aç.
3. **Paketlenmemiş öğe yükle** → `amazon-wishlist-tool` klasörünü seç.
4. Amazon.com.tr'de bir istek listesi aç (`https://www.amazon.com.tr/hz/wishlist/ls`). Ürünlerin yanında onay kutuları görünmeli.

Kodu güncelledikten sonra `chrome://extensions`'ta eklentinin ↻ (yeniden yükle) butonuna bas ve Amazon sekmesini yenile.

## Kullanım
### Toplu taşıma
0. Araçlar varsayılan olarak gizli. Liste başlığının sağındaki **⋯** menüsünden **Toplu düzenle (taşı / seç)**'ye bas. Kapatmak için araç çubuğundaki **Bitti ✓**, `Esc` (seçim boşken) ya da aynı menü öğesi.
1. Kaynak listeyi aç. Üstteki araç çubuğunda: **Tümünü seç**, **Seçimi temizle**, seçili sayısı, arama kutusu (ör. "Oral-B" yaz → **Eşleşenleri seç**).
2. **Hedef liste**yi seç (Listelerim menüsünden otomatik okunur).
3. İstersen **Dry-run** anahtarını aç: hiçbir şey taşınmaz, sadece ne olacağı gösterilir.
4. **Taşı →** onay sormadan hemen başlar. Yanlışsa sonuç panelindeki **↩ Geri al** ile geri döner.
5. Yedek kendiliğinden alınmaz; istersen önce **Tüm listeleri yedekle**.
6. İlerleme çubuğu ve sonunda taşınan / taşınamayan / atlanan ürünler listesi görünür.

Bir şey yarıda kalırsa (hata, sayfa yenileme) iş hafızada durur. Sayfa açılınca "Yarım kalan iş var" bandı çıkar: **Devam et**, **Hatalıları tekrar dene** ya da **Vazgeç**.

### Liste özetleri ve önizleme
Sol "Listelerim" menüsünde her listenin altında **son eklenme tarihi • ürün sayısı** görünür (ör. `14.11.2026 • 46 ürün`). ▸ okuna basınca listenin tamamı (en yeniden eskiye; görsel, başlık, tarih, fiyat) açılır, aynı anda 5 ürün görünür, tekerlek ya da kaydırma çubuğuyla kaydırılır; "Listeyi aç ↗" (yeni sekmede açar) ve "↻ Yenile" oradadır.
- Sayı için her liste sonuna kadar okunur (yalnız GET, aralarda 800–1500 ms). İlk açılışta 24 liste ~1–2 dk'da dolar.
- **Güncel kalma:** Açık liste her ziyarette yeniden okunur; diğer listeler 30 dakikadan eskiyse yenilenir.
- **Arka planda:** Amazon.com.tr'nin herhangi bir sayfasını açtığında (ödeme, sepet ve giriş sayfaları hariç) eklenti sayfa tamamen yüklenip boşa çıkınca, düşük öncelikli isteklerle ve aralarda 2–4 sn bekleyerek eskimiş listeleri sessizce yeniler. Ekranda hiçbir şey değişmez; aynı anda yalnız bir sekme çalışır. Fiyat geçmişi de bu okumalarla birikir.
- "Son güncelleme" = listedeki en yeni ürünün eklenme tarihi (Amazon liste değişiklik tarihini göstermiyor; çıkarılan ürünler tarihi etkilemez).
- Taşıma/geri alma bitince kaynak ve hedef listenin özeti kendiliğinden yenilenir.

### Tüm listelerim sekmesi
Amazon'daki **Listelerim | Diğer Listeler** sekmelerinin yanında **Tüm listelerim** sekmesi var. Bütün listeler kart olarak görünür: kapakta listedeki en yeni 1–4 ürünün görseli, altında ad ve `son eklenme • N ürün`. Karta tıkla → liste açılır; sağ üstteki ••• menüsünde "Yeni sekmede aç" ve "↻ Yenile". Üstteki kutu liste ve ürün adlarında arar ("Dune" → kitap); sıralama: menü sırası, son eklenen, ürün sayısı, ad. Adres `#wlt-all` ile biter, sayfa yenilense de sekme açık kalır.

### Fiyat geçmişi (yalnız Amazon, yalnız yerel)
Liste özetleri ve açık liste okunurken her ürünün fiyatı günde bir kez bilgisayarında saklanır (ek istek yok). Fiyat değişen ürünlerde rozet çıkar: `⬇ %18 · en düşük 219,00 TL` ya da `⬆ %5`, liste sayfasında yanında küçük bir fiyat grafiği. Rozetin üzerine gelince panel açılır: tüm zamanların en düşük / ortalama / en yüksek fiyatı ve seçilebilir geçmiş (7 / 12 / 30 / 90 gün / Tümü). Fiyat kayıtlı en düşükteyse rozette **★ şimdi en düşükte** yazar. "Tüm listelerim" kartlarında `⬇ N üründe indirim` sayacı görünür. Geçmiş, eklenti kurulduktan sonra birikmeye başlar; fiyatı hiç değişmeyen ürünlerde rozet çıkmaz.

### Liste etiketi (isteğe bağlı)
Sol menüde listenin önizlemesini aç (▸) → **🏷 Etiket**, ya da Tüm listelerim kartının ••• menüsü → **Etiket**. Emoji ve/veya renk seç; sol menüde, hedef seçicide ve kartlarda görünür. Etiketsiz listeler değişmez.

### Ayarlar ve eklenti verisi
Popup → **⚙️ Ayarlar ve veri**. Özellikleri tek tek açıp kapatabilir (fiyat rozetleri, indirim sayacı, etiketler, taşıma animasyonu, arka plan yenileme, yenileme aralığı) ve eklentinin yerel verisini **dışa aktarabilirsin**. Eklentiyi kaldırınca Chrome bu veriyi siler; yeniden kurduktan sonra aynı sayfadan **İçe aktar** ile geri yükle (birleştirir, hiçbir şey silmez).

### Yerel yedek (eklenti klasöründe, git dışı)
Bir kez kur: Ayarlar sayfasındaki **📁 Yerel yedek** bölümü kurulum komutunu eklenti kimliğiyle birlikte gösterir:
```bash
./native/install.sh <eklenti-kimliği>
```
Sonra veri değiştikçe `yedek/veri-son.json` ve `yedek/gunluk/veri-YYYY-MM-DD.json` (son 30 gün) kendiliğinden yazılır. Eklentiyi kaldırıp aynı klasörden yeniden yüklersen kimlik aynı kalır; ayarlar sayfası "Sıfırdan kurulum algılandı" der, **En son yedeği geri yükle**'ye bas. Chrome eklentinin kendi klasörüne yazamadığı için yazma işini `native/wlt_host.py` yapar (yalnız yedek klasörüne yazar, ağ yok). macOS, Chrome'un başlattığı süreçlerin `~/Documents`'a erişimini engellediği için (belirtisi: "Native host has exited") yazıcının kopyası ve veri `~/Library/Application Support/wishlist-tools/` altında durur; repo kökündeki `yedek` oraya giden bir bağlantıdır. Yazıcı hataları: `~/Library/Logs/wishlist-tools-host.log`. `native/wlt_host.py` değişirse `install.sh`'yi yeniden çalıştır. Kaldırmak: `./native/install.sh --kaldir`.

Olaylar ayrıca `yedek/log.txt`'de okunabilir biçimde tutulur (taşıma, geri alma, fiyat değişimi, liste ürün sayısı, etiket, ayar, yedek). Örnek:
```
2026-11-16 06:00:00  TAŞIMA     ✓ “Oral-B diş fırçası” (B0…) Beğendiklerim → Apple
2026-11-16 06:17:26  FİYAT      ⬇ %9 “Oral-B” (B0…) 219,00 TL → 199,90 TL · Apple
```

### JSON yedek
Liste sayfasındaki ya da popup'taki **Tüm listeleri yedekle** butonu bütün listeleri sonuna kadar (lazy-load sayfalarını tek tek) okuyup `wishlist-backup-YYYY-MM-DD-HHmm.json` dosyasını indirir. Biçim `schemaVersion: 1`:
```json
{
  "schemaVersion": 1,
  "exportedAt": "2026-11-15T12:00:00.000Z",
  "lists": [{ "id": "…", "name": "…", "itemCount": 3, "complete": true,
              "items": [{ "asin": "…", "title": "…", "price": { "value": 174.9, "display": "174,90 TL" },
                          "addedDate": { "raw": "14 Kasım 2026 tarihinde eklendi", "iso": "2026-11-14" },
                          "comment": "" }] }],
  "verification": { "allComplete": true, "warnings": [] }
}
```
`complete: false` olan liste sonuna kadar okunamamış demektir; `verification.warnings`'e bak.

### Günlük ve geri alma
- Eklenti ikonuna tıkla → **Günlük** sekmesi: işlemler toplu işlem (batch) kartları halinde; tarih, durum ve metin filtresi var. **Günlüğü JSON olarak indir** / **Günlüğü temizle** (yalnız eklentinin yerel kaydını siler, Amazon'a dokunmaz). Günlük 5000 kayıtta dolunca en eskiler düşer.
- **Son taşımayı geri al** (İşlemler sekmesi) ya da bir kartın **Bu işlemi geri al** butonu: başarılı taşınan ürünleri hedef listeden kaynak listeye geri taşır. Onay sayfada istenir. Gerekirse eklenti hedef listenin sayfasına kendisi gider.
- Ürün artık hedef listede değilse atlanır ve raporlanır. Geri alma da günlüğe `type: "undo"` olarak yazılır.
- **Debug modu** (İşlemler → Ayarlar): console'a ayrıntılı `[WLT]` logları basar.

## Dosyalar
| Dosya | Görev |
|---|---|
| `manifest.json` | MV3 tanımı |
| `selectors.js` | Amazon seçicileri (tek yer; Amazon değişirse burayı güncelle) |
| `lib/util.js`, `lib/storage.js`, `lib/backup.js` | Yardımcılar, depolama/günlük, JSON yedek |
| `content/mover.js`, `content/undo.js` | Taşıma motoru, geri alma |
| `content/prices.js`, `content/listmeta.js`, `content/allgrid.js`, `content/tags.js` | Fiyat geçmişi, liste özetleri, Tüm listelerim, liste etiketleri |
| `content.js`, `content.css` | Sayfa arayüzü |
| `popup/` | Popup (İşlemler, Günlük) |
| `background.js`, `lib/localbackup.js`, `native/` | Yerel yedek (otomatik yazma, yerel Python yazıcısı, kurulum betiği) |
| `options/`, `lib/prefs.js` | Ayarlar sayfası, veri dışa/içe aktarma, özellik anahtarları |
| `docs/` | Amazon DOM notları ve modül sözleşmesi |

## Amazon arayüzü değişirse
1. `debug` modunu aç, console'daki `[WLT]` hatalarına bak.
2. DevTools'ta ilgili öğeyi incele, `selectors.js`'i güncelle (`docs/amazon-dom.md`'de mevcut yapı anlatılıyor).
3. Taşıma başarısını algılayan sinyaller `content/mover.js` → `WLT.mover.SUCCESS_CHECK` içinde.

Sürüm geçmişi ve sürüm kuralı: [CHANGELOG.md](CHANGELOG.md)

## Lisans
[MIT](LICENSE)
