# Değişiklik günlüğü

## Sürüm kuralı (Doğukan, 2026-11-15)
- `version` yalnız Doğukan'a sunulan, denenmiş bir paket için artar: hata düzeltmesi topluluğu → yama (0.2.**1**), yeni özellik topluluğu → küçük sürüm (0.**3**.0). Her küçük düzeltmede artmaz.
- Geliştirme sırasında tarayıcıda hangi kodun yüklü olduğunu görmek için yalnız `version_name` değişir: `0.2.0-dev.1`, `0.2.0-dev.2` … (Chrome kartında bu görünür). Sürüm çıkınca `version_name` yeniden `version` ile aynı olur.
- Git geçmişi yeniden yazılmaz; sürümler `vX.Y.Z` etiketleriyle işaretlenir.

## Yayınlanmadı (0.2.0-dev.4)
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
