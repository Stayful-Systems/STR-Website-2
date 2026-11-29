"""Phone recording (55c, ad 5b on the lead database route): the customer's calculator on a phone, then the example report.

    python3 report_walk.py --brief <path to brief.json>      (brief version 2, format "phone_recording")

Scenes follow the five screen lines (timed on the voiceover, ld_common.scene_times):
  L1 the offer over the phone showing the calculator (phone_frames[0])
  L2 the form filled with the example (phone_frames[1])
  L3 the report summary scrolling inside the phone (report_pages[0]), stamped "Example report"
  L4 short let vs long let (report_pages[1]) whole in its card, with the labelled figure under it, stamped
  L5 "Get your free income report", the company and the logo
Output in brief.out_dir: phone_9x16.mp4, phone_4x5.mp4, phone_1x1.mp4, poster.png, first-frame.png, render-info.json.
On failure: one line `ERR <code>` on stderr and a non-zero exit; nothing from the brief is ever printed.
"""
import argparse
import bisect
import os
import sys

from PIL import Image, ImageChops

import components as comp
import ld_common as L
from video import RenderError, W, ease_io, prog


def _open(resolve, rel):
    p = resolve(rel)
    if not os.path.isfile(p):
        raise RenderError("missing_asset")
    try:
        return Image.open(p).convert("RGB")
    except Exception:
        raise RenderError("missing_asset")


def build(brief, resolve, dur, pal):
    frames = brief.get("phone_frames") or []
    if not frames:
        raise RenderError("bad_brief")
    phone_imgs = [_open(resolve, f) for f in frames[:2]]
    if len(phone_imgs) == 1:
        phone_imgs.append(phone_imgs[0])
    pages = [_open(resolve, p) for p in brief["report_pages"][:2]]
    if len(pages) == 1:
        pages.append(pages[0])
    logo = None
    if brief["brand"].get("logo"):
        try:
            logo = L.load_logo_plated(resolve(brief["brand"]["logo"]), height=60)
        except Exception:
            logo = None
    company = brief["brand"]["company"].strip()
    lines = brief["screen_lines"]
    strip = L.logo_strip(pal, logo, company)
    bars = [L.headline_bar(t, pal) for t in lines[:4]]
    stamp = L.stamp_sprite(brief["stamp"], pal)
    ph = L.CONTENT_BOTTOM - L.CONTENT_TOP
    phones = [L.phone_shell(img, ph) for img in phone_imgs]
    # L3: the summary page at the phone's screen width, scrolled from the top.
    screen_w = phones[0].width - 28
    summary = pages[0].resize((screen_w, max(1, int(pages[0].height * screen_w / pages[0].width))), Image.LANCZOS)
    compare = L.page_card(pages[1], L.CARD_MAX_W, ph - 150)
    figure = None
    if brief.get("figure_label"):
        figure = L.text_sprite(comp.fitted_text(brief["figure_label"], "med", pal["ink"], W - 2 * L.PAD_X, 3, 34, 28, 1.2))
    cta_logo = None
    if brief["brand"].get("logo"):
        try:
            cta_logo = L.load_logo_plated(resolve(brief["brand"]["logo"]), height=110, max_w=360)
        except Exception:
            cta_logo = None
    cta = L.cta_block(pal, company, cta_logo, lines[4])
    times = L.scene_times(brief["script"]["lines"], dur)

    def phone_at(cv, idx, t0, t):
        spr = phones[idx]
        e = L.ease_in_scene(t, t0)
        cv.put(spr, (W - spr.width) // 2, L.CONTENT_TOP + int(30 * (1 - e)), e)

    variant = L.frame_variant(brief)
    # Frame one (Batch 68, Phase 3b): the phone itself, big, with the offer on the bar from the first frame and the phone
    # sliding up into place over the first two seconds. 'a': straight-on on a solid near-black recording stage (a bright,
    # sharp screen, a thin rim so the dark body reads); 'b': tilted and cropped close on the bare base.
    stage_top = L.BAR_Y + bars[0].height + 22
    stage_bottom = 1110
    stage_h = stage_bottom - stage_top
    stage = L.rec_stage(W, stage_h, pal, radius=0).convert("RGB")
    big_a = L.phone_shell(phone_imgs[0], int(stage_h * 1.3), rim=(78, 80, 90))
    a_x = (W - big_a.width) // 2
    big_b = L.tilted(L.phone_shell(phone_imgs[-1], 1180), 8)
    b_top = L.STRIP_Y + L.STRIP_H + 20
    b_bar_y = 890
    b_h = b_bar_y - 14 - b_top
    b_mask = L.clip_region(W - 2 * L.PAD_X, b_h)
    b_x = (W - 2 * L.PAD_X - big_b.width) // 2 + 30

    def first_scene(cv, t):
        s = L.slide(t)
        if variant == "b":
            box = Image.new("RGBA", (W - 2 * L.PAD_X, b_h), (0, 0, 0, 0))
            box.paste(big_b, (b_x, -70 + s), big_b)
            box.putalpha(ImageChops.multiply(box.getchannel("A"), b_mask))
            L.put_dynamic(cv, box, L.PAD_X, b_top, (L.PAD_X, b_top, W - L.PAD_X, b_top + b_h))
            cv.put(stamp, W - L.PAD_X - stamp.width - 24, b_top + 24)
        else:
            st = stage.copy()
            st.paste(big_a, (a_x, 64 + s), big_a)
            L.put_dynamic(cv, st, 0, stage_top)

    def draw(cv, t):
        k = max(0, bisect.bisect_right(times, t) - 1)
        t0 = times[k]
        if k < 4:
            cv.put(strip, L.PAD_X, L.STRIP_Y)
            # the first bar is there from the first frame (no fade from empty); the others ease in
            cv.put(bars[k], L.PAD_X, b_bar_y if (k == 0 and variant == "b") else L.BAR_Y, 1.0 if k == 0 else L.ease_in_scene(t, t0, 0.3))
        if k == 0:
            first_scene(cv, t)
        elif k == 1:
            phone_at(cv, 1, t0, t)
        elif k == 2:
            body = phones[0]
            x = (W - body.width) // 2
            y = L.CONTENT_TOP
            cv.put(body, x, y)
            # scroll the summary inside the screen: from the top to at most 40% down
            span = max(0, summary.height - (body.height - 28))
            off = int(min(span, summary.height * 0.4) * ease_io(prog(t, t0 + 0.3, times[3] if len(times) > 3 else t0 + 4)))
            view = summary.crop((0, off, summary.width, off + body.height - 28))
            L.put_dynamic(cv, L.rounded_card(view, view.width, view.height, radius=44, border=(0, 0, 0, 0)), x + 14, y + 14)
            cv.put(stamp, x + body.width - stamp.width - 24, y + 30)
        elif k == 3:
            x = (W - compare.width) // 2
            e = L.ease_in_scene(t, t0)
            cv.put(compare, x, L.CONTENT_TOP, e)
            cv.put(stamp, x + compare.width - stamp.width - 18, L.CONTENT_TOP + 18, e)
            if figure is not None:
                cv.put(figure, L.PAD_X, L.CONTENT_TOP + compare.height + 24, L.ease_in_scene(t, t0 + 0.4))
        else:
            e = L.ease_in_scene(t, t0)
            cv.put(cta, L.PAD_X, L.cta_y(cta) + int(30 * (1 - e)), e)

    return draw, ["L1", "L2", "L3", "L4", "L5"]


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
        brief = L.load_brief_v2(args.brief, "phone_recording")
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
