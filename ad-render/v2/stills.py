"""v2 stills: the still ads of a pack, from one JSON brief.

    python3 ad-render/v2/stills.py --brief brief.json

Writes every requested PNG into the brief's out_dir and `stills.json` beside them:

    {"version": 3, "files": [{"file", "layout", "size", "width", "height",
                              "texts": [{"text", "role", "px", "box": [x0, y0, x1, y1]}],
                              "min_px": int, "inside_safe": bool}]}

The TypeScript gate (src/lib/ad-packs/stills-gate.ts) reads that manifest: the sizes, the company name and the
example label on every ad, the claims and numbers in every drawn line, and the kit's type sizes.

Exit codes: 0 done; 2 `ERR bad_brief`; 3 `ERR missing_asset`; 4 `ERR render_failed`. Only the code is printed
(never a brief text, a path or a figure). No network is used.
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

from PIL import Image  # noqa: E402

import brief as brief_mod  # noqa: E402
import layouts  # noqa: E402
from palette import palette  # noqa: E402

LOGO_MAX_BYTES = 5 * 1024 * 1024
SAFE_9X16 = (270, 1250)


def fail(code, exit_code):
    sys.stderr.write("ERR %s\n" % code)
    sys.exit(exit_code)


def load_logo(folder, rel):
    if rel is None:
        return None
    path = os.path.join(folder, rel)
    try:
        if os.path.getsize(path) > LOGO_MAX_BYTES:
            return None
        with open(path, "rb") as fh:
            head = fh.read(8)
        if not (head.startswith(b"\x89PNG") or head.startswith(b"\xff\xd8")):
            return None
        im = Image.open(path).convert("RGBA")
        box = im.getbbox()
        return im.crop(box) if box else None
    except (OSError, ValueError):
        return None


def inside_safe(texts, size, height):
    lo, hi = SAFE_9X16 if size == "9x16" else (0, height)
    return all(t["box"][1] >= lo and t["box"][3] <= hi for t in texts)


def load_photo(folder, rel):
    """The customer's own photo (1 Dec 2026, the kit's photo-led frames), or None. Never the kit's own."""
    if not rel:
        return None
    path = os.path.join(folder, rel)
    try:
        if os.path.getsize(path) > 12 * 1024 * 1024:
            return None
        with open(path, "rb") as fh:
            head = fh.read(8)
        if not (head.startswith(b"\x89PNG") or head.startswith(b"\xff\xd8")):
            return None
        return Image.open(path).convert("RGB")
    except (OSError, ValueError):
        return None


def render_all(b, folder):
    pals = {}
    logo = load_logo(folder, b["brand"]["logo"])
    photo = load_photo(folder, b["brand"].get("photo"))
    out_dir = os.path.join(folder, b["out_dir"])
    os.makedirs(out_dir, exist_ok=True)
    files = []
    for o in b["outputs"]:
        look = o.get("look", "paper")
        if look not in pals:
            pals[look] = palette(b["brand"]["colour"], look)
        frame = layouts.render(b, pals[look], logo, o["layout"], o["size"], o, photo)
        W, H = layouts.SIZES[o["size"]]
        frame.im.convert("RGB").save(os.path.join(out_dir, o["file"]), optimize=True)
        texts = [t for t in frame.texts if t["text"].strip()]
        files.append({
            "file": o["file"],
            "layout": o["layout"],
            "size": o["size"],
            "width": W,
            "height": H,
            "texts": texts,
            "min_px": min((t["px"] for t in texts), default=0),
            "inside_safe": inside_safe(texts, o["size"], H),
        })
    manifest = {"version": 3, "files": files}
    with open(os.path.join(out_dir, "stills.json"), "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, ensure_ascii=False)
    return manifest


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--brief", required=True)
    a = ap.parse_args(argv)
    try:
        with open(a.brief, encoding="utf-8") as fh:
            b = json.load(fh)
        brief_mod.validate(b)
    except (OSError, ValueError, brief_mod.BadBrief):
        fail("bad_brief", 2)
    folder = os.path.dirname(os.path.abspath(a.brief))
    if b["brand"]["logo"] is not None and not os.path.isfile(os.path.join(folder, b["brand"]["logo"])):
        fail("missing_asset", 3)
    try:
        render_all(b, folder)
    except Exception:  # noqa: BLE001 - only a code ever leaves this process
        fail("render_failed", 4)
    return 0


if __name__ == "__main__":
    sys.exit(main())
