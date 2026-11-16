#!/bin/bash
# Wishlist Tools yerel yedek yazıcısını Chrome'a (varsa Brave/Chromium/Arc'a da) tanıtır.
# Kullanım: ./native/install.sh <eklenti-kimliği>
# Kimlik: chrome://extensions → Wishlist Tools kartındaki "Kimlik" (ayarlar sayfası da gösterir).
# Ne yapar: native/.launcher.sh (git dışı) ve tarayıcının NativeMessagingHosts klasörüne
# com.wishlisttools.backup.json yazar. Başka hiçbir şeye dokunmaz. Kaldırmak: ./native/install.sh --kaldir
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
  exit 0
fi

ID="${1:-}"
if [[ ! "$ID" =~ ^[a-p]{32}$ ]]; then
  echo "Kullanım: $0 <eklenti-kimliği>  (32 harf, a–p; chrome://extensions'ta görünür)" >&2
  exit 1
fi

PY="$(command -v python3 || true)"
[[ -z "$PY" ]] && { echo "python3 bulunamadı" >&2; exit 1; }

LAUNCHER="$HERE/.launcher.sh"
printf '#!/bin/bash\nexec "%s" "%s" "$@"\n' "$PY" "$HERE/wlt_host.py" > "$LAUNCHER"
chmod +x "$LAUNCHER"

MANIFEST=$(cat <<EOF
{
  "name": "$NAME",
  "description": "Wishlist Tools yerel yedek yazıcısı",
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
echo "Tamam. Yedekler: $(dirname "$HERE")/yedek/  · Tarayıcıyı yeniden başlatmak gerekmez; ayarlar sayfasını yenile."
