# UI v2 (Doğukan onayı, 2026-11-15)

Amaç: en az sürtünmeyle seçip taşımak. Kurallar değişmez: silme yok, taşıma yalnız UI otomasyonu, işlemler arası randomDelay, dış istek yok, Türkçe samimi metin, `wlt-` önekli DOM, innerHTML ile güvenilmez veri basma yok (textContent).

## Sayfa (content.js + content.css)
1. **Alt sabit çubuk:** ≥1 ürün seçiliyken ekran altında yapışkan çubuk: `✅ N seçili · Hedef [▾] · [Önizle] [Taşı →] · ✕(seçimi temizle)`. Seçim 0 olunca kaybolur. Üstteki araç çubuğundaki hedef/taşı kontrolleriyle aynı durumu paylaşır (tek kaynak).
2. **Shift ile aralık seçimi:** son tıklanan kutu ile Shift+tık arasındaki tüm (görünür, `wlt-moved` olmayan) satırlar son tıklananın durumuna getirilir.
3. **Karta tıklayınca seç:** ürün kartının boş alanına tıklama seçimi değiştirir. `a, button, input, select, textarea, label, [role=button], .a-button, .a-popover, [data-action]` ve bunların içindeki tıklamalar HARİÇ. Metin seçimi yapılıyorsa (getSelection boş değil) değiştirme.
4. **Dry-run anahtarı yerine "Önizle" butonu:** Önizle = kuru çalıştırma (hiçbir şey taşımaz, günlüğe yazmaz). Sonuç panelinde "Şimdi gerçekten taşı" butonu: aynı seçim ve hedefle doğrudan gerçek taşımaya geçer (2026-11-16'dan beri onay/yedek kapısı yok). Ayarlardaki `dryRun` artık "Taşı da önce önizlesin" anlamına gelmez; popup'ta bu ayar kaldırılır (bkz. popup). Eski `dryRun` ayarı yoksayılır.
5. **Sayfada geri al:** sonuç panelinde (gerçek taşıma bittiyse ve success>0) "↩ Geri al" butonu → `WLT.undo.start(summary.batchId, {dryRun:false})`. Üst araç çubuğunda "↩ Son taşımayı geri al" (`WLT.store.getLastUndoableBatch()`; yoksa devre dışı + title ipucu). Geri alma batch'leri için buton gösterme.
6. **Son hedefler:** `WLT.store.setSettings({ recentTargets: [{id,name}, …] })` en fazla 3, en yeni başta; başarılı (gerçek) taşıma sonrası güncellenir. Hedef seçici açılınca bunlar "Son kullanılanlar" grubu olarak en üstte; son seçilen hedef varsayılan seçili gelir (açık listeyle aynıysa değil).
7. **Aranabilir hedef seçici:** `<select>` yerine kendi küçük combobox'ımız: input + açılır liste; yazdıkça Türkçe büyük/küçük harf duyarsız filtre (`toLocaleLowerCase('tr')`), ↑/↓/Enter/Esc ile klavye, tıklayınca seç. Açık liste hariç. Hem üst araç çubuğunda hem alt çubukta aynı bileşen (iki örnek, ortak durum).
8. **Klavye kısayolları** (odak input/textarea/select/contenteditable'da DEĞİLKEN; modal açıkken devre dışı): `A` tümünü seç, `Esc` seçimi temizle (modal açıksa modalı kapatır — zaten var), `/` başlık arama kutusuna odak, `Enter` (≥1 seçili ve hedef seçiliyse) Taşı akışını başlat, `P` Önizle. Araç çubuğunda küçük "⌨" ipucu (title ile kısayol listesi).
9. **Amazon'a uyumlu sade stil:** Amazon Ember/Arial yazı, butonlar Amazon'un yuvarlak gri/sarı (birincil: `#FFD814` arka plan, `#FCD200` kenar, siyah yazı) stiline yakın; araç çubuğu kompakt tek satır (sığmazsa sarar); seçili kart `outline: 2px solid #007185` + çok hafif `#F0F8FA` arka plan.
10. **Taşıma sırasında satır rozeti:** `wlt:job` olaylarından: iş başında seçili her satıra `⏳ sırada`, `item-start` → `🔄 taşınıyor`, `item-done` → `✅ taşındı` / `❌ hata` (title=hata mesajı) / `⏭ atlandı`; önizlemede `👁 taşınacak`. Rozet satırın sağ üstünde küçük hap. Yeni iş başlayınca eski rozetler temizlenir.
11. **Responsive / canlı güncelleme:**
    - Listelerim menüsü değişirse (liste eklendi/silindi/yeniden adlandı) hedef seçici kendini yeniler: menü kapsayıcısında MutationObserver + `visibilitychange`/`focus` olaylarında yeniden oku. Seçili hedef artık yoksa seçim temizlenir ve kullanıcıya küçük toast.
    - Ürünler eklenip çıktıkça sayaç ve "Tümünü seç" doğru kalır (zaten observer var; kaldırılan satırlar seçimden düşer).
    - Dar ekranda (≤ 700px) araç çubuğu iki satıra sarar, alt çubuk tam genişlik, combobox listesi ekran dışına taşmaz.

## Popup (popup/*)
1. **Yenilenmiş düzen:** üstte özet kartı: son yedek (göreli zaman: "2 saat önce") + son işlem ("Hoparlör → Beğendiklerim · ✅1"). Sekmeler ikonlu (⚙️ İşlemler, 📜 Günlük).
2. `dryRun` ayar satırını kaldır (artık sayfada "Önizle" butonu var); Debug kalır.
3. Günlük kartlarında rozet renkleri, tür ikonu (➡️ taşıma, ↩️ geri alma), daha okunur aralıklar. Boş durum metni samimi.
4. Amazon'a uyumlu renkler (birincil `#FFD814`), açık/koyu tema korunur, 380px genişlik.
5. Davranış ve `WLT.store` kullanımı aynı kalır; yalnız `getSettings().dryRun` kullanımı kalkar.

## Toplu düzenleme modu (2026-11-15, Doğukan isteği)
- Varsayılan kapalı. Giriş: Amazon'un liste ⋯ menüsüne (`#overflow-menu-popover-container ul`) eklenen "Toplu düzenle (taşı / seç)" öğesi; menü bulunamazsa 8 sn sonra ⋯ yanına küçük "Toplu düzenle" düğmesi.
- Kapalıyken gizli: üst araç çubuğu, onay kutuları, alt çubuk, seçim vurgusu; kart tıklaması ve kısayollar çalışmaz.
- Her zaman görünür: satır rozetleri, ilerleme kartı, sonuç paneli, yarım iş bandı, popup işlevleri.
- Kapatma: "Bitti ✓", seçim boşken Esc, menü öğesi. İş sürerken kapatılamaz. Kapatınca seçim temizlenir.
