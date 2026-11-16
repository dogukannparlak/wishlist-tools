# Değişiklik günlüğü

## Sürüm kuralı (Doğukan, 2026-11-15)
- `version` yalnız Doğukan'a sunulan, denenmiş bir paket için artar: hata düzeltmesi topluluğu → yama (0.2.**1**), yeni özellik topluluğu → küçük sürüm (0.**3**.0). Her küçük düzeltmede artmaz.
- Geliştirme sırasında tarayıcıda hangi kodun yüklü olduğunu görmek için yalnız `version_name` değişir: `0.2.0-dev.1`, `0.2.0-dev.2` … (Chrome kartında bu görünür). Sürüm çıkınca `version_name` yeniden `version` ile aynı olur.
- Git geçmişi yeniden yazılmaz; sürümler `vX.Y.Z` etiketleriyle işaretlenir.

## Yayınlanmadı (0.2.0-dev.9)
- **Okunabilir olay günlüğü `yedek/log.txt`:** taşıma/geri alma (ürün, ASIN, kaynak → hedef, hata), fiyat değişimi (⬇/⬆ %, eski → yeni, ürünün listeleri), liste ürün sayısı değişimi, etiket ve ayar değişiklikleri, yedek alımları ve yedek hataları satır satır eklenir. 5 MB'ı aşınca `log-<tarih>.txt` olarak kenara alınır. İlk fiyat kaydı ve aynı kalan fiyat yazılmaz.
- Yedeklerde liste adları: dosyanın başında `lists` (id, ad, ürün sayısı); her fiyat kaydında ürünün bulunduğu listeler (`lists`); etiketlerde liste adı (`name`). Bunlar yalnız dosyada durur, içe aktarırken atılır.
- Düzeltme: Chrome'dan başlatılan yazıcı ~/Documents korumasına takılıp kapanıyordu ("Native host has exited"). Yazıcı ve veri artık `~/Library/Application Support/wishlist-tools/` altında; repo kökündeki `yedek` oraya bağlantı. Yazıcı stderr'i `~/Library/Logs/wishlist-tools-host.log`'a yazılır.
- **Yerel yedek (eklenti klasörü):** veri değişince `yedek/veri-son.json` ve son 30 günün günlük kopyası (`yedek/gunluk/`) kendiliğinden yazılır; klasör .gitignore'da. Chrome eklentinin kendi klasörüne yazmasına izin vermediği için yazma işini `native/wlt_host.py` (native messaging) yapar; kurulum bir kez: `./native/install.sh <eklenti-kimliği>`. Yeni izin: `nativeMessaging`; yeni arka plan betiği `background.js`.
- Güvenceler: yeni veri yedektekinden belirgin az ise (ör. sıfırdan kurulum) üzerine yazılmaz; sıfırdan kurulumda otomatik yedek, geri yükleme ya da "Yeni başla" seçilene kadar duraklar. Geri yükleme birleştirir, silmez. Liste özetleri yedeğe girmez (büyük, kendiliğinden yeniden okunur).
- **Ayarlar sayfası** (popup → "⚙️ Ayarlar ve veri" ya da `chrome://extensions` → Ayrıntılar → Uzantı seçenekleri): fiyat rozetleri, varsayılan fiyat geçmişi günü, indirim sayacı, liste etiketleri, taşıma animasyonu, arka plan yenileme, özetlerin eskime süresi (15 dk – 12 saat), debug. Debug popup'tan buraya taşındı.
- **Eklenti verisini dışa / içe aktar:** fiyat geçmişi, günlük, etiketler, liste özetleri ve ayarlar tek JSON'da. İçe aktarma yalnız birleştirir (aynı gün yerel fiyat kazanır, yerel etiket/ayar korunur, günlük tekrarsız eklenir); yarım iş ve sekme kilidi taşınmaz. Liste yedeği (wishlist-backup) yüklenirse açıklamayla reddedilir.
- **Fiyat ayrıntı paneli:** rozetin üzerine gelince (ya da Tab ile odaklanınca) tüm zamanların en düşük / ortalama / en yüksek fiyatı, seçilebilir geçmiş (7 / 12 / 30 / 90 gün / Tümü; seçim hatırlanır), bugünkü fiyat ve grafik. "Tüm zamanlar" = kayıtlı geçmiş (ürün başına en fazla 180 gün).
- **★ şimdi en düşükte** vurgusu: fiyat kayıtlı en düşükteyse rozet yeşil dolgulu olur.
- **Tüm listelerim:** kart kapağında `⬇ N üründe indirim` sayacı, üst özette toplamı.
- **Taşıma animasyonu:** taşınan satır sağa kayıp kapanır (hareket azaltma açıksa yalnız solar); ilerleme kartında canlı ✓ / ✗ / ↷ sayacı; sol menüde kaynak ve hedefin ürün sayısı taşırken canlı değişir.
- **Liste etiketi (isteğe bağlı):** emoji ve/veya renk; sol menü önizlemesi ya da kart ••• menüsünden "🏷 Etiket". Sol menüde, hedef seçicide ve kartlarda görünür.
- **Onaysız akış:** Taşı, Geri al, Devam et, Hatalıları tekrar dene ve Vazgeç artık onay sormaz; "Önce yedek alalım mı?" kapısı kaldırıldı. Güvence: sonuç panelindeki ↩ Geri al.
- Hedef açılır listesi alt çubukta Hedef kutusunun hizasında açılır.

## 0.2.0 — 2026-11-15
Geriye dönük birleştirme: commit mesajlarındaki iç numaralar (0.2.1 … 0.6.1) geliştirme adımlarıydı; hepsi bu sürümde toplandı.
- **Toplu düzenleme modu** (⋯ menüsü → "Toplu düzenle"): onay kutuları, alt sabit çubuk, Shift/kart ile seçim, aranabilir hedef liste + son hedefler, Önizle, kısayollar, satır rozetleri, sayfada geri al.
- **Liste özetleri:** sol menüde `son eklenme • N ürün` ve ▸ kaydırmalı önizleme (yeni sekmede "Listeyi aç ↗").
- **Tüm listelerim sekmesi:** kart ızgarası, arama, sıralama, ••• menü.
- **Fiyat geçmişi** (yalnız Amazon, yerel): ⬇/⬆ rozet ve mini grafik.
- **Güncel kalma:** açık liste her ziyarette; diğer Amazon sayfalarında sessiz arka plan yenileme (30 dk eskime, tek sekme, düşük öncelik).
- Popup v2, sağlamlık düzeltmeleri (ayar yarışı, günlük kesme, zaman aşımı doğrulaması, sekme kilidi), seçim kutusu görünümü.

## 0.1.0 — 2026-11-15
İlk çalışan sürüm: toplu taşıma (UI otomasyonu), dry-run, JSON yedek (schemaVersion 1), günlük, geri alma; canlı testte taşıma ve geri alma doğrulandı.
