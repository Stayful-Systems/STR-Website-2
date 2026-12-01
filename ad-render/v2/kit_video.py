"""Kit videos (Zac, 1 Dec 2026): the lead database pack's video drawn as the ad kit's own frames, moving.

    python3 v2/kit_video.py --brief <path to brief.json>      (brief version 2, format "kit_video")

The video tells its own angle (pack-plan.ts) with the kit's designs (kitdesigns.py), timed on the five screen lines:
  L1 the hook in Anton on highlighter bars, over the customer's photo (or the library photo) slowly closing in,
     else over a pale wash of their colour
  L2 the first proof, built in front of the viewer: the bar race running out, the big number landing, the ledger
     filling line by line (which one comes from the video's telling)
  L3 the second proof, a different design
  L4 the third screen line on bars over the photo, closer in
  L5 the call to action on bars, with the button
Each scene cuts in over a quarter second. The frames stop at y=1060 ("9x16v"); the captions (ld_common) sit under them,
so the 4:5 and 1:1 cuts keep everything. Voice, captions, checks and the encode are ld_common.encode, unchanged.
Output in brief.out_dir: phone_9x16.mp4, phone_4x5.mp4, phone_1x1.mp4, poster.png, first-frame.png, render-info.json.
On failure: one line `ERR <code>` on stderr and a non-zero exit; nothing from the brief is ever printed.
"""
import argparse
import bisect
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
for p in (HERE, ROOT):
    if p not in sys.path:
        sys.path.insert(0, p)

from PIL import Image  # noqa: E402

import kitdesigns as K  # noqa: E402
import ld_common as L  # noqa: E402
from layouts import _caption, _hook_lines  # noqa: E402
from palette import palette  # noqa: E402
from stills import load_logo, load_photo  # noqa: E402
from video import RenderError, W  # noqa: E402

SIZE = "9x16v"
SAFE_TOP, SAFE_BOTTOM = K.SAFE[SIZE]
BUILD = 1.3          # seconds a proof takes to build
CUT = 0.25           # the cross-fade into each scene
ZOOM = 0.08          # how far the photo closes in over the video
PUSH = 0.035         # the slow push-in on every proof frame across its scene (movement every second, as the kit asks)
TELLINGS = ("compare", "empty", "ledger", "quietest", "year", "big")


def proofs(telling, f):
    """The two proof designs for the video's telling, never the same one twice, never one the figures cannot show."""
    has_left = bool(f.get("left") and f["left"].get("amount", 0) > 0)
    pick = {
        "compare": ["race", "big"],
        "empty": ["big0", "race_empty" if f.get("empty") else "big"],
        "ledger": ["ledger", "big"],
        "quietest": ["bigq" if f.get("quiet") else "big", "ledger"],
        "year": ["race", "ledger"],
        "big": ["big", "race" if has_left else "ledger"],
    }[telling]
    out = []
    for k in pick:
        if k == "race" and not has_left:
            k = "ledger" if "ledger" not in pick else "big"
        if k in out:
            k = "ledger" if k != "ledger" else "big"
        out.append(k)
    return out


def check_kit(b):
    """The part of the brief this renderer adds to version 2."""
    k = b.get("kit")
    if not isinstance(k, dict) or k.get("telling") not in TELLINGS:
        L.bad()
    f = k.get("figures")
    if not isinstance(f, dict) or not isinstance(f.get("right"), dict) or not isinstance(f.get("big"), dict) or not isinstance(f.get("breakdown"), dict):
        L.bad()
    for key in ("label", "cta", "cta_sub"):
        if not isinstance(k.get(key), str) or not k[key].strip():
            L.bad()
    lines = k.get("cta_lines")
    if not isinstance(lines, list) or not lines or not all(isinstance(x, str) and x.strip() for x in lines):
        L.bad()
    if b.get("photo") is not None and not L.safe_rel(b["photo"]):
        L.bad()


def build(brief, resolve, dur, _pal):
    check_kit(brief)
    k = brief["kit"]
    folder = os.path.dirname(resolve("x"))
    pal = palette(brief["brand"]["colour"], "paper")
    logo = load_logo(folder, brief["brand"].get("logo"))
    photo = load_photo(folder, brief.get("photo"))
    f = k["figures"]
    # what kitdesigns reads (the stills brief's shape, only the parts it needs)
    kb = {"brand": {"company": brief["brand"]["company"].strip()}, "label": k["label"], "figures": f,
          "copy": {"photo_compare": {"cta": k["cta"], "cta_sub": k["cta_sub"]}}}
    lines = brief["screen_lines"]
    p1, p2 = proofs(k["telling"], f)
    scenes = [("hook", lines[0]), (p1, lines[1]), (p2, lines[2]), ("mid", lines[3]), ("cta", lines[4])]
    times = L.scene_times(brief["script"]["lines"], dur)
    ends = times[1:] + [dur]
    cache = {}

    def draw_scene(i, t):
        kind, line = scenes[i]
        t0, t1 = times[i], ends[i]
        # the ledger fills line by line across most of its scene; the race and the number build in BUILD seconds
        build = max(BUILD, 0.7 * (t1 - t0)) if kind == "ledger" else BUILD
        p = 1.0 if t - t0 >= build else round(max(0.0, (t - t0) / build) * 24) / 24
        zoom = 1.0 + ZOOM * round(min(1.0, t / max(1.0, dur)) * 40) / 40
        key = (i, p if kind not in ("hook", "mid") else round(zoom, 3))
        if key in cache:
            return cache[key]
        if kind == "hook":
            sp = K.bars(kb, pal, logo, SIZE, [line], photo=photo, zoom=zoom)
        elif kind == "mid":
            sp = K.bars(kb, pal, logo, SIZE, [line], photo=photo, zoom=zoom + 0.04)
        elif kind == "cta":
            sp = K.bars(kb, pal, logo, SIZE, list(k["cta_lines"]), cta=True, small=k["cta_sub"])
        elif kind in ("race", "race_empty"):
            sp = K.race(kb, pal, logo, SIZE, empty=kind == "race_empty", cta=False, p=p)
        elif kind == "ledger":
            sp = K.ledger(kb, pal, logo, SIZE, cta=False, p=p)
        elif kind == "big0":
            sp = K.big(kb, pal, logo, SIZE, 0, _hook_lines(line, 56, 900)[:2], cta=False, p=p)
        elif kind == "bigq":
            sp = K.big(kb, pal, logo, SIZE, f["quiet"]["amount"], _caption(f["quiet"]), cta=False, p=p)
        else:
            sp = K.big(kb, pal, logo, SIZE, f["big"]["amount"], _caption(f["big"]), cta=False, p=p)
        im = sp.im.convert("RGB")
        if len(cache) > 400:
            cache.clear()
        cache[key] = im
        return im

    def push(im, i, t):
        """A proof frame closes in slowly about the middle of its content band (the photo frames already zoom)."""
        if scenes[i][0] in ("hook", "mid", "cta"):
            return im
        e = min(1.0, max(0.0, (t - times[i]) / max(0.5, ends[i] - times[i])))
        z = 1.0 + PUSH * e
        if z <= 1.001:
            return im
        cx, cy = W / 2, (SAFE_TOP + SAFE_BOTTOM) / 2
        w, h = im.width / z, im.height / z
        box = (cx - w / 2, cy - h * (cy / im.height), cx + w / 2, cy + h * (1 - cy / im.height))
        return im.resize(im.size, Image.BILINEAR, box=box)

    def draw(cv, t):
        i = max(0, bisect.bisect_right(times, t) - 1)
        box = (0, SAFE_TOP, W, SAFE_BOTTOM)
        if cv.im is None:              # the measuring passes: only where the picture's content sits
            cv.mark(*box)
            return
        im = push(draw_scene(i, t), i, t)
        if i > 0 and t - times[i] < CUT:
            prev = push(draw_scene(i - 1, times[i] - 0.01), i - 1, times[i] - 0.01)
            im = Image.blend(prev, im, max(0.0, min(1.0, (t - times[i]) / CUT)))
        L.put_dynamic(cv, im, 0, 0, box)

    return draw, ["L1", "L2:" + p1, "L3:" + p2, "L4", "L5"]


class _QuietParser(argparse.ArgumentParser):
    def error(self, message):
        raise SystemExit(2)


def main(argv=None):
    ap = _QuietParser()
    ap.add_argument("--brief", required=True)
    try:
        args = ap.parse_args(argv)
    except SystemExit:
        sys.stderr.write("ERR bad_brief\n")
        return 2
    try:
        brief = L.load_brief_v2(args.brief, "kit_video")
        L.encode(brief, L.resolver(args.brief), build)
    except RenderError as e:
        if getattr(e, "check", None):
            sys.stderr.write("CHECK %s\n" % e.check)
        sys.stderr.write("ERR %s\n" % e.code)
        return 1
    except Exception:
        sys.stderr.write("ERR render_failed\n")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
