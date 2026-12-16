#!/usr/bin/env python3
"""Amazon Wishlist Tool yerel yedek yazıcısı (Chrome native messaging host).

Eklenti veriyi gönderir, bu betik repo kökündeki `yedek/` klasörüne yazar (.gitignore'da).
Yalnız `yedek/` içine yazar ve yalnız oradan okur; ağ yok, silme yalnız eski günlük kopyaları
(en yeni KEEP_DAILY dosya kalır).

Mesajlar (JSON):
  {"cmd": "ping"}                                   -> {"ok", "dir", "files"}
  {"cmd": "save", "data": {...}, "meta": {...}}     -> {"ok", "path", "bytes"}
  {"cmd": "list"}                                   -> {"ok", "files": [{name, bytes, mtime}]}
  {"cmd": "load", "name": "...", "offset": 0}       -> {"ok", "chunk", "next", "total"}
  {"cmd": "append", "lines": ["..."]}               -> {"ok", "written"}  (yedek/log.txt'ye ekler)
Chrome'a giden tek mesaj en fazla 1 MB olabilir: "load" parça parça döner.
"""
import datetime
import json
import os
import re
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# install.sh, macOS'un Belgeler korumasına (TCC) takılmamak için veriyi Library altında tutar ve
# repo kökündeki `yedek` bağlantısını oraya yöneltir; yolu WLT_YEDEK_DIR ile verir.
DIR = os.environ.get("WLT_YEDEK_DIR") or os.path.join(ROOT, "yedek")
DAILY = os.path.join(DIR, "gunluk")
LATEST = "veri-son.json"
KEEP_DAILY = 30
TEXT_LOG = "log.txt"           # okunabilir olay günlüğü (yalnız eklenir)
TEXT_LOG_MAX = 5 * 1024 * 1024 # bunu aşınca log-YYYY-MM-DD-HHMMSS.txt adıyla kenara alınır
CHUNK = 200_000  # karakter; en kötü durumda (4 bayt/karakter) 800 KB, Chrome sınırı 1 MB
NAME_RE = re.compile(r"^(veri-son\.json|gunluk/veri-\d{4}-\d{2}-\d{2}\.json)$")


def read_msg():
    raw = sys.stdin.buffer.read(4)
    if len(raw) < 4:
        return None
    (n,) = struct.unpack("<I", raw)
    return json.loads(sys.stdin.buffer.read(n).decode("utf-8"))


def send(obj):
    b = json.dumps(obj, ensure_ascii=False).encode("utf-8")
    sys.stdout.buffer.write(struct.pack("<I", len(b)))
    sys.stdout.buffer.write(b)
    sys.stdout.buffer.flush()


def atomic_write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def files():
    out = []
    for rel in [LATEST] + sorted(
        ("gunluk/" + n for n in (os.listdir(DAILY) if os.path.isdir(DAILY) else [])), reverse=True
    ):
        if not NAME_RE.match(rel):
            continue
        p = os.path.join(DIR, rel)
        if os.path.isfile(p):
            st = os.stat(p)
            out.append({"name": rel, "bytes": st.st_size, "mtime": int(st.st_mtime * 1000)})
    return out


def prune():
    if not os.path.isdir(DAILY):
        return
    daily = sorted(n for n in os.listdir(DAILY) if NAME_RE.match("gunluk/" + n))
    for n in daily[:-KEEP_DAILY]:
        os.remove(os.path.join(DAILY, n))


def weight(data):
    """Yedeğin "dolu"luğu: günlük kaydı sayısı ve fiyat geçmişi olan ürün sayısı."""
    log = data.get("wlt_log") if isinstance(data, dict) else None
    return (len(log) if isinstance(log, list) else 0,
            sum(1 for k in (data or {}) if str(k).startswith("wlt_p_")))


def shrinks(new_data):
    """Yeni veri eldekinden belirgin biçimde azsa True (ör. sıfırdan kurulum sonrası boş veri)."""
    p = os.path.join(DIR, LATEST)
    if not os.path.isfile(p):
        return None
    try:
        with open(p, encoding="utf-8") as f:
            old = json.load(f).get("data") or {}
    except Exception:
        return None
    (ol, op), (nl, np_) = weight(old), weight(new_data)
    if nl < ol or (op >= 20 and np_ < op * 0.5):
        return {"old_log": ol, "old_prices": op, "new_log": nl, "new_prices": np_}
    return None


def append_text(lines):
    os.makedirs(DIR, exist_ok=True)
    p = os.path.join(DIR, TEXT_LOG)
    if os.path.isfile(p) and os.path.getsize(p) > TEXT_LOG_MAX:
        os.replace(p, os.path.join(DIR, "log-%s.txt" % datetime.datetime.now().strftime("%Y-%m-%d-%H%M%S")))
    clean = [str(l).replace("\r", " ").replace("\n", " ") for l in lines if str(l).strip()]
    if clean:
        with open(p, "a", encoding="utf-8") as f:
            f.write("\n".join(clean) + "\n")
    return len(clean)


def now_str():
    return datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def handle(msg):
    cmd = msg.get("cmd")
    if cmd == "ping":
        return {"ok": True, "dir": DIR, "files": files()}
    if cmd == "list":
        return {"ok": True, "files": files()}
    if cmd == "save":
        data = msg.get("data")
        if not isinstance(data, dict):
            return {"ok": False, "error": "data yok"}
        sh = None if msg.get("force") else shrinks(data)
        if sh:
            return {"ok": False, "shrink": sh,
                    "error": "Yeni veri yedektekinden az (günlük %(new_log)d < %(old_log)d ya da fiyat %(new_prices)d / %(old_prices)d); üzerine yazılmadı." % sh}
        doc = {
            "kind": "wishlist-tools-data",
            "schemaVersion": 1,
            "exportedAt": datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S.000Z"),
            "lists": (msg.get("meta") or {}).pop("lists", None) or [],
            "meta": msg.get("meta") or {},
            "data": data,
        }
        text = json.dumps(doc, ensure_ascii=False)
        atomic_write(os.path.join(DIR, LATEST), text)
        day = datetime.date.today().isoformat()
        atomic_write(os.path.join(DAILY, "veri-%s.json" % day), text)
        prune()
        size = len(text.encode("utf-8"))
        why = (msg.get("meta") or {}).get("reason") or ""
        append_text(["%s  YEDEK      veri-son.json + gunluk/veri-%s.json yazıldı (%d KB)%s" % (now_str(), day, max(1, size // 1024), (" · " + why) if why else "")])
        return {"ok": True, "path": os.path.join(DIR, LATEST), "bytes": size}
    if cmd == "append":
        lines = msg.get("lines")
        if not isinstance(lines, list):
            return {"ok": False, "error": "lines yok"}
        return {"ok": True, "written": append_text(lines[:5000])}
    if cmd == "load":
        name = str(msg.get("name") or LATEST)
        if not NAME_RE.match(name):
            return {"ok": False, "error": "geçersiz dosya adı"}
        p = os.path.join(DIR, name)
        if not os.path.isfile(p):
            return {"ok": False, "error": "dosya yok"}
        with open(p, encoding="utf-8") as f:
            text = f.read()
        off = max(0, int(msg.get("offset") or 0))
        chunk = text[off : off + CHUNK]
        nxt = off + len(chunk)
        return {"ok": True, "chunk": chunk, "next": nxt if nxt < len(text) else None, "total": len(text)}
    return {"ok": False, "error": "bilinmeyen komut"}


def main():
    while True:
        try:
            msg = read_msg()
        except Exception as e:  # bozuk mesaj
            send({"ok": False, "error": "okunamadı: %s" % e})
            return
        if msg is None:
            return
        try:
            send(handle(msg))
        except Exception as e:
            send({"ok": False, "error": str(e)})


if __name__ == "__main__":
    main()
