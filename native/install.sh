#!/bin/bash
# Amazon Wishlist Tool yerel yedek yazıcısını Chrome'a (varsa Brave/Chromium/Arc'a da) tanıtır.
# Kullanım: ./native/install.sh <eklenti-kimliği>
# Kimlik: chrome://extensions → Amazon Wishlist Tool kartındaki "Kimlik" (ayarlar sayfası da gösterir).
# Ne yapar: yazıcıyı ~/Library/Application Support/wishlist-tools/ altına kopyalar, repo kökünde
# oraya giden `yedek` bağlantısını kurar ve tarayıcının NativeMessagingHosts klasörüne
# com.wishlisttools.backup.json yazar. Güncellemeden sonra yeniden çalıştır (yazıcı kopyası tazelenir). Kaldırmak: ./native/install.sh --kaldir
set -euo pipefail

NAME="com.wishlisttools.backup"
HERE="$(cd "$(dirname "$0")" && pwd)"
SUP="$HOME/Library/Application Support"
DIRS=(
  "$SUP/Google/Chrome/NativeMessagingHosts"
  "$SUP/Google/Chrome Beta/NativeMessagingHosts"
  "$SUP/BraveSoftware/Brave-Browser/NativeMessagingHosts"
  "$SUP/Chromium/NativeMessagingHosts"
  "$SUP/Arc/User Data/NativeMessagingHosts"
)

if [[ "${1:-}" == "--kaldir" ]]; then
  for d in "${DIRS[@]}"; do [[ -f "$d/$NAME.json" ]] && rm "$d/$NAME.json" && echo "kaldırıldı: $d/$NAME.json"; done
  echo "Veri dokunulmadı: $HOME/Library/Application Support/wishlist-tools/yedek"
  exit 0
fi

ID="${1:-}"
if [[ ! "$ID" =~ ^[a-p]{32}$ ]]; then
  echo "Kullanım: $0 <eklenti-kimliği>  (32 harf, a–p; chrome://extensions'ta görünür)" >&2
  exit 1
fi

PY="$(command -v python3 || true)"
[[ -z "$PY" ]] && { echo "python3 bulunamadı" >&2; exit 1; }

# macOS, Chrome'un başlattığı süreçlerin ~/Documents'a erişimini engelleyebiliyor (TCC; belirtisi:
# "Native host has exited"). Bu yüzden yazıcı ve veri Library altında durur; repo kökündeki
# `yedek` bir bağlantıdır (git dışı), dosyaları yine eklenti klasöründen görürsün.
APP="$HOME/Library/Application Support/wishlist-tools"
DATA="$APP/yedek"
LOG="$HOME/Library/Logs/wishlist-tools-host.log"
REPO="$(dirname "$HERE")"
mkdir -p "$DATA/gunluk"
cp "$HERE/wlt_host.py" "$APP/wlt_host.py"
LAUNCHER="$APP/launcher.sh"
cat > "$LAUNCHER" <<EOF2
#!/bin/bash
export WLT_YEDEK_DIR="$DATA"
echo "\$(date '+%F %T') başladı \$*" >> "$LOG"
exec "$PY" "$APP/wlt_host.py" "\$@" 2>> "$LOG"
EOF2
chmod +x "$LAUNCHER"
[[ -f "$HERE/.launcher.sh" ]] && rm "$HERE/.launcher.sh"   # eski sürümün ürettiği dosya

# repo/yedek → Library'deki veri klasörü
if [[ -L "$REPO/yedek" || ! -e "$REPO/yedek" ]]; then
  ln -sfn "$DATA" "$REPO/yedek"
elif [[ -d "$REPO/yedek" ]]; then
  cp -Rn "$REPO/yedek/." "$DATA/" && mv "$REPO/yedek" "$REPO/yedek.eski-$(date +%s)" && ln -s "$DATA" "$REPO/yedek"
  echo "eski yedek/ klasörü kopyalandı ve yedek.eski-* olarak bırakıldı"
fi

MANIFEST=$(cat <<EOF
{
  "name": "$NAME",
  "description": "Amazon Wishlist Tool yerel yedek yazıcısı",
  "path": "$LAUNCHER",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://$ID/"]
}
EOF
)

n=0
for d in "${DIRS[@]}"; do
  parent="$(dirname "$d")"
  [[ -d "$parent" ]] || continue
  mkdir -p "$d"
  printf '%s\n' "$MANIFEST" > "$d/$NAME.json"
  echo "kuruldu: $d/$NAME.json"
  n=$((n+1))
done
[[ $n -eq 0 ]] && { echo "Chrome/Brave profili bulunamadı" >&2; exit 1; }
echo "Tamam. Yedekler: $REPO/yedek → $DATA"
echo "Hata olursa: $LOG · Tarayıcıyı yeniden başlatmak gerekmez; ayarlar sayfasını yenile."
