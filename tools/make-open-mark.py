#!/usr/bin/env python3
"""Regenerate the opening screen's embedded mark from the real mark file.

The overlay's mark must be assigned in the statement that creates the layer, so it is embedded as a
data URI rather than fetched. This script is the only thing that writes that constant: it decodes
public/forge-mark.png, re-encodes a small WebP thumbnail, rewrites THUMB in public/forge-open.js and
records the source file's sha256 in tools/open-mark.hash. A mark changed in one place and not the
other then fails tests/check-open-mark.js instead of shipping a stale or blank overlay.
"""
import base64, hashlib, io, pathlib, re, sys
try:
    from PIL import Image
except ImportError:
    sys.exit("Pillow is required: this runs in the workspace box, not the tools box")

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "public" / "forge-mark.png"
JS = ROOT / "public" / "forge-open.js"
HASH = ROOT / "tools" / "open-mark.hash"
MAX_W, MAX_H = 200, 230

def main():
    if not SRC.exists():
        sys.exit("missing " + str(SRC))
    raw = SRC.read_bytes()
    img = Image.open(io.BytesIO(raw)).convert("RGBA")
    img.thumbnail((MAX_W, MAX_H), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, "WEBP", quality=82, method=6)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    uri = "data:image/webp;base64," + b64
    src = JS.read_text(encoding="utf-8")
    new, n = re.subn(r"var THUMB = 'data:image/webp;base64,[A-Za-z0-9+/=]+'", "var THUMB = '" + uri + "'", src, count=1)
    if n != 1:
        sys.exit("could not find the THUMB constant in forge-open.js")
    JS.write_text(new, encoding="utf-8")
    HASH.write_text(hashlib.sha256(raw).hexdigest() + "\n", encoding="utf-8")
    print("embedded %dx%d webp, %d bytes base64; source sha256 %s" % (img.width, img.height, len(b64), hashlib.sha256(raw).hexdigest()[:16]))

if __name__ == "__main__":
    main()
