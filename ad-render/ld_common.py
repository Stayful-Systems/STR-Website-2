"""Shared parts of the two lead database videos (report_walk.py and loupe.py), brief version 2.

The base is white or the report's cream (#F5F4ED), never the brand colour full-bleed. The brand colour is used for
four things only: the logo strip, the headline bar, the caption highlight and the end button. Key content sits between
y=270 and y=1250 of the 9:16 frame, so the 4:5 and 1:1 crops (video.pick_crops) hold all of it; they are cut from the
9:16 frame, whose background is the ad's own solid base, so nothing is ever blurred to fill a gap. Captions, the voice
and the encode come from notice.py and video.py unchanged (imported, not copied).
"""
import json
import os

import re
import subprocess

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps

import components as comp
import theme
from notice import Page, _group_words, page_windows
from theme import font
from video import Canvas, H, W, RenderError, _sprite_info, has_audio, measure_extent, pick_crops, probe_duration, prog, ease_out, render_all, run

# The 9:16 bands (px).
STRIP_Y, STRIP_H = 276, 96
BAR_Y = 392                     # headline bar top
CONTENT_TOP, CONTENT_BOTTOM = 590, 1090
CAP_BOTTOM = 1250
PAD_X = 60
# One sans pair (Archivo SemiBold for lines to read, Medium for labels) at a few fixed sizes (px on the 1080 frame).
SIZE_HEAD, SIZE_HEAD_MIN = 52, 36       # the headline bar
SIZE_CAP = 50                           # captions
SIZE_BUTTON, SIZE_NAME, SIZE_OWNER, SIZE_STAMP = 52, 56, 40, 32
EDGE_MARGIN = 24                        # no text closer than this to the frame or a crop edge
FIRST_FRAME_MIN_SHARE = 0.12            # share of frame-one pixels that are not the base colour
LOGO_MIN_CONTRAST = 1.5                 # a logo's ink against its plate (WCAG ratio)
LOGO_MIN_SHARE = 0.03                   # share of the logo's visible pixels that reach it
LOUDNESS_LUFS, LOUDNESS_TP = -14.0, -2.0
VOICE_LEAD = 0.1                        # the voice starts at most this long after frame one
CARD_MAX_W = 960
LEAD = 0.12
OUT_SIZES = ("9x16", "4x5", "1x1")
BASES = ("#F5F4ED", "#FFFFFF")


def bad():
    raise RenderError("bad_brief")


def safe_rel(p):
    if not isinstance(p, str) or not p or len(p) > 400 or p.startswith("/") or "\\" in p or ":" in p:
        return False
    return all(seg not in ("", ".", "..") for seg in p.split("/"))


def load_brief_v2(path, fmt):
    try:
        with open(path, "r", encoding="utf-8") as fh:
            b = json.load(fh)
    except (OSError, ValueError):
        bad()
    if not isinstance(b, dict) or b.get("version") != 2 or b.get("format") != fmt:
        bad()
    brand = b.get("brand") or {}
    rgb = theme.parse_hex(brand.get("colour"))
    if rgb is None or not isinstance(brand.get("company"), str) or not brand["company"].strip():
        bad()
    if b.get("base") not in BASES:
        bad()
    lines = b.get("screen_lines")
    if not isinstance(lines, list) or len(lines) != 5 or not all(isinstance(x, str) and x.strip() for x in lines):
        bad()
    pages = b.get("report_pages")
    if not isinstance(pages, list) or not pages or not all(safe_rel(p) for p in pages):
        bad()
    logo = brand.get("logo")
    if logo is not None and not safe_rel(logo):
        bad()
    script = b.get("script") or {}
    if not isinstance(script.get("words"), list) or not isinstance(script.get("lines"), list) or not script["lines"]:
        bad()
    if not isinstance(b.get("stamp"), str) or not b["stamp"]:
        bad()
    for k in ("audio", "out_dir"):
        if not safe_rel(b.get(k)):
            bad()
    if b.get("out_prefix") not in ("phone", "loupe"):
        bad()
    b["rgb"] = rgb
    b["base_rgb"] = theme.parse_hex(b["base"])
    return b


def resolver(brief_path):
    base = os.path.dirname(os.path.abspath(brief_path))

    def resolve(rel):
        return os.path.join(base, rel)

    return resolve


# ------------------------------------------------------------------ pure helpers (tested)
def scene_times(script_lines, dur, n=5):
    """Start time of each of the n scenes: the first at 0, the last at the last spoken line (the CTA), the middle ones
    at their own spoken line when there is one, else spread evenly between the first and the last line."""
    starts = [max(0.0, float(l["start"]) - LEAD) for l in script_lines]
    if not starts:
        return [dur * i / n for i in range(n)]
    out = [0.0]
    last = starts[-1] if len(starts) > 1 else dur * (n - 1) / n
    if len(starts) == n:
        out += starts[1:]
    else:
        a = starts[1] if len(starts) > 2 else dur / n
        for i in range(1, n - 1):
            out.append(a + (last - a) * (i - 1) / max(1, n - 2))
        out.append(last)
    # strictly increasing
    for i in range(1, len(out)):
        out[i] = max(out[i], out[i - 1] + 0.4)
    return out


def fit_rect(src_w, src_h, box_w, box_h):
    """The largest (w, h) of the source's shape inside the box (scale down only as needed; never stretched)."""
    if src_w <= 0 or src_h <= 0:
        return 0, 0
    k = min(box_w / src_w, box_h / src_h)
    return max(1, int(src_w * k)), max(1, int(src_h * k))


def palette_v2(rgb, base_rgb):
    """The two videos' colours: the base for the ground, the brand only for strip, bar, highlight and button."""
    tc = theme.pick_text(rgb)
    on_base = theme.pick_text(base_rgb)
    t = theme.derive_tints(rgb)
    mark = rgb if theme.contrast(rgb, (255, 255, 255)) >= 2.0 else t["deep"]
    return {
        "base": tuple(base_rgb),
        "brand": tuple(rgb),
        "brand_text": tc,
        "ink": on_base,
        "plate": (255, 255, 255) if base_rgb != (255, 255, 255) else (240, 240, 236),
        "panel_text": theme.TEXT_ON_LIGHT,
        "mark": mark,
        "mark_text": theme.pick_text(mark),
        "strip": tuple(rgb) + (255,),
    }


# ------------------------------------------------------------------ sprites
def rounded_card(img, width, height, radius=34, border=(0, 0, 0, 28)):
    """An image whole inside a rounded white card of exactly (width, height); the image is scaled to fit, never cut."""
    card = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    mask = Image.new("L", (width, height), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, width - 1, height - 1), radius=radius, fill=255)
    inner = Image.new("RGBA", (width, height), (255, 255, 255, 255))
    w, h = fit_rect(img.width, img.height, width, height)
    inner.paste(img.convert("RGB").resize((w, h), Image.LANCZOS), ((width - w) // 2, (height - h) // 2))
    card.paste(inner, (0, 0), mask)
    ImageDraw.Draw(card).rounded_rectangle((0, 0, width - 1, height - 1), radius=radius, outline=border, width=2)
    return card


def page_card(page, box_w=CARD_MAX_W, box_h=CONTENT_BOTTOM - CONTENT_TOP):
    w, h = fit_rect(page.width, page.height, box_w, box_h)
    return rounded_card(page, w, h)


def text_sprite(spr):
    """Flag a sprite as text, so the edge check (text_cut_off) measures it."""
    spr.ld_text = True
    return spr


def stamp_sprite(text, pal, size=SIZE_STAMP):
    f = font("semi", size)
    tw = int(f.getlength(text))
    padx, pady = 22, 12
    asc, dsc = f.getmetrics()
    spr = Image.new("RGBA", (tw + padx * 2, asc + dsc + pady * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(spr)
    d.rounded_rectangle((0, 0, spr.width - 1, spr.height - 1), radius=spr.height // 2, fill=(17, 17, 17, 235))
    d.text((padx, pady + asc), text, font=f, fill=(255, 255, 255, 255), anchor="ls")
    return text_sprite(spr)


def headline_bar(text, pal, width=W - 2 * PAD_X):
    """The headline on a solid brand-colour bar (the frame-one offer and each scene line)."""
    lines, size, lhp, ok = theme.fit(text, "semi", width - 64, 2, SIZE_HEAD, SIZE_HEAD_MIN, 1.14)
    spr = comp.text_block(lines, "semi", size, pal["brand_text"], lhp)
    h = spr.height + 44
    bar = Image.new("RGBA", (width, h), (0, 0, 0, 0))
    ImageDraw.Draw(bar).rounded_rectangle((0, 0, width - 1, h - 1), radius=28, fill=pal["brand"] + (255,))
    bar.alpha_composite(spr, (26, (h - spr.height) // 2))
    return text_sprite(bar)


# ------------------------------------------------------------------ the plate a logo sits on
# The same rule as src/lib/images/shrink-plan.ts (choosePlate): a solid logo, or a dark see-through one, sits on white;
# a see-through logo whose visible parts are light (a white logo on nothing) sits on a dark plate. Never a logo the
# viewer cannot see. notice.py (Academy) keeps components.load_logo and its always-white chip.
DARK_PLATE = (31, 41, 55)


def _channel(v):
    c = v / 255.0
    return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4


def relative_luminance(r, g, b):
    return 0.2126 * _channel(r) + 0.7152 * _channel(g) + 0.0722 * _channel(b)


def contrast_against_white(luminance):
    return 1.05 / (luminance + 0.05)


def choose_plate(clear_share, visible_luminance):
    """"white" or "dark". clear_share is the share (0 to 1) of see-through pixels; visible_luminance the mean
    relative luminance (0 to 1) of the rest."""
    if clear_share > 0.02 and contrast_against_white(visible_luminance) < 2:
        return "dark"
    return "white"


def plate_of_image(im):
    """The plate for an RGBA picture, measured on a small copy."""
    small = im.convert("RGBA")
    small.thumbnail((96, 96))
    px = list(small.getdata())
    if not px:
        return "white"
    clear = 0
    total_lum = 0.0
    seen = 0
    for r, g, b, a in px:
        if a < 128:
            clear += 1
            continue
        total_lum += relative_luminance(r, g, b)
        seen += 1
    return choose_plate(clear / len(px), total_lum / seen if seen else 0.0)


def load_logo_plated(path, height=64, max_w=220):
    """comp.load_logo with the plate chosen by plate_of_image: trimmed, on a white chip or, for a light see-through
    logo, on a dark one."""
    src = ImageOps.exif_transpose(Image.open(path)).convert("RGBA")
    plate = plate_of_image(src)    # measured before the trim: the empty border is what shows it is see-through
    bb = src.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()
    if bb:
        src = src.crop(bb)
    k = min(height / src.height, max_w / src.width)
    src = src.resize((max(1, int(src.width * k)), max(1, int(src.height * k))), Image.LANCZOS)
    pad = 10
    fill = DARK_PLATE + (255,) if plate == "dark" else (255, 255, 255, 255)
    chip = Image.new("RGBA", (src.width + pad * 2, src.height + pad * 2), (0, 0, 0, 0))
    ImageDraw.Draw(chip).rounded_rectangle((0, 0, chip.width - 1, chip.height - 1), radius=14, fill=fill)
    chip.alpha_composite(src, (pad, pad))
    return chip


def logo_strip(pal, logo, company):
    return text_sprite(comp.brand_strip(pal["strip"], W - 2 * PAD_X, logo=logo, company=company, text_colour=pal["brand_text"], height=STRIP_H))


def button_sprite(text, pal, size=SIZE_BUTTON):
    """A real-looking button: rounded, padded, a soft drop shadow and a thin light edge along the top."""
    f = font("semi", size)
    asc, dsc = f.getmetrics()
    padx, pady, sh = 70, 28, 26
    w, h = int(f.getlength(text)) + padx * 2, asc + dsc + pady * 2
    out = Image.new("RGBA", (w + sh * 2, h + sh * 2 + 12), (0, 0, 0, 0))
    shadow = Image.new("RGBA", out.size, (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((sh, sh + 12, sh + w - 1, sh + 12 + h - 1), radius=h // 2, fill=(0, 0, 0, 110))
    out.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(11)))
    d = ImageDraw.Draw(out)
    d.rounded_rectangle((sh, sh, sh + w - 1, sh + h - 1), radius=h // 2, fill=pal["brand"] + (255,))
    light = tuple(int(v) for v in theme.mix(pal["brand"], 255, 0.22))
    d.arc((sh, sh, sh + h, sh + h), 180, 270, fill=light + (255,), width=3)
    d.line((sh + h // 2, sh + 1, sh + w - h // 2, sh + 1), fill=light + (255,), width=3)
    d.arc((sh + w - h, sh, sh + w, sh + h), 270, 360, fill=light + (255,), width=3)
    d.text((sh + w / 2, sh + pady + asc), text, font=f, fill=tuple(pal["brand_text"]) + (255,), anchor="ms")
    return text_sprite(out)


def cta_block(pal, company, logo, cta):
    """The end card: logo, company name, the button, "You stay the owner."."""
    btn = button_sprite(cta, pal)
    name = comp.fitted_text(company, "semi", pal["ink"], W - 2 * PAD_X, 2, SIZE_NAME, 40, 1.14, align="center")
    owner = comp.fitted_text("You stay the owner.", "med", pal["ink"], W - 2 * PAD_X, 1, SIZE_OWNER, 34, 1.1, align="center")
    parts = [p for p in (logo, name, btn, owner) if p is not None]
    return text_sprite(comp.vstack(parts, gap=30, align="center", width=W - 2 * PAD_X))


def cta_y(cta):
    """The end card centred on the middle of the content band."""
    return (CONTENT_TOP + CAP_BOTTOM - 260) // 2 - cta.height // 2


def phone_shell(screen, height, rim=None):
    """A plain phone around a drawn screen: a dark rounded body, the screen inset, nothing else. rim: a light edge colour,
    so a dark body still reads against a dark stage."""
    sw, sh = fit_rect(screen.width, screen.height, int(height * 0.462), height - 28)
    body_w, body_h = sw + 28, sh + 28
    body = Image.new("RGBA", (body_w, body_h), (0, 0, 0, 0))
    ImageDraw.Draw(body).rounded_rectangle((0, 0, body_w - 1, body_h - 1), radius=56, fill=(24, 24, 27, 255),
                                           outline=(tuple(rim) + (255,)) if rim else None, width=3 if rim else 0)
    mask = Image.new("L", (sw, sh), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, sw - 1, sh - 1), radius=44, fill=255)
    body.paste(screen.convert("RGB").resize((sw, sh), Image.LANCZOS), (14, 14), mask)
    return body


# ------------------------------------------------------------------ frame-one variants (Batch 68, Phase 3b)
FRAME_VARIANTS = ("a", "b")
REC_DARK = (18, 19, 22)         # the recording screen: neutral near-black, never the brand colour
REC_RED = (220, 38, 38)


def frame_variant(brief):
    """'a' or 'b': which of the ad's two frame-one layouts this set uses (a missing or odd value reads as 'a')."""
    v = brief.get("frame_variant")
    return v if v in FRAME_VARIANTS else "a"


def rec_stage(width, height, pal, radius=44):
    """A dark screen-recording stage: near-black rounded panel, a red record dot and a timer, level bars down the sides."""
    st = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    d = ImageDraw.Draw(st)
    d.rounded_rectangle((0, 0, width - 1, height - 1), radius=radius, fill=REC_DARK + (255,))
    d.ellipse((78, 40, 106, 68), fill=REC_RED + (255,))
    f = font("semi", 34)
    d.text((122, 54), "REC  00:07", font=f, fill=(235, 235, 235, 255), anchor="lm")
    for side in (0, 1):
        for i in range(9):
            bw = 14 + (i * 5) % 22
            y = 150 + i * 46
            if y > height - 120:
                break
            x = 70 if side == 0 else width - 70 - bw
            d.rounded_rectangle((x, y, x + bw, y + 12), radius=6, fill=(70, 72, 78, 255))
    return st


def wash(img, amount):
    """The picture faded toward white (amount 0 to 1): a page seen 'out of focus' behind a magnifier."""
    img = img.convert("RGB")
    return Image.blend(img, Image.new("RGB", img.size, (255, 255, 255)), amount)


def dim(img, factor):
    """The picture darkened (factor 0 to 1 of its brightness): a screen seen on a recording monitor."""
    return Image.eval(img.convert("RGB"), lambda v: int(v * factor))


def crisp(img, vignette=0.38, contrast=1.1):
    """A page made crisp, not grey: a little more contrast and a soft dark vignette toward the edges (never an overall wash)."""
    from PIL import ImageEnhance
    img = ImageEnhance.Contrast(img.convert("RGB")).enhance(contrast)
    w, h = img.size
    small = Image.new("L", (64, 64), 0)
    px = small.load()
    for yy in range(64):
        for xx in range(64):
            dx, dy = (xx - 31.5) / 31.5, (yy - 31.5) / 31.5
            r = min(1.0, (dx * dx + dy * dy) ** 0.5 / 1.25)
            px[xx, yy] = int(255 * vignette * max(0.0, r - 0.45) / 0.55)
    mask = small.resize((w, h), Image.BILINEAR)
    return Image.composite(Image.new("RGB", (w, h), (10, 12, 14)), img, mask)


def slide(t, dist=44, dur=2.2):
    """Pixels still to travel at time t: dist at 0, 0 from dur on (the gentle movement of the first two seconds)."""
    return int(round(dist * (1 - ease_out(prog(t, 0.0, dur)))))


def put_dynamic(cv, img, x, y, box=None):
    """Place a picture made for this frame only (not cached like Canvas.put's sprites, so the render's memory stays flat).
    RGBA pictures are pasted by their alpha. box is its fixed (x0, y0, x1, y1) for the extent pass (default: its visible box)."""
    x, y = int(x), int(y)
    if box is None:
        bb = (img.getchannel("A") if img.mode == "RGBA" else Image.new("L", img.size, 255)).point(lambda v: 255 if v > 40 else 0).getbbox()
        if bb is None:
            return
        box = (x + bb[0], y + bb[1], x + bb[2], y + bb[3])
    cv.mark(*box)
    if cv.im is not None:
        if img.mode == "RGBA":
            cv.im.paste(img, (x, y), img)
        else:
            cv.im.paste(img, (x, y))


def tilted(sprite, degrees):
    """The sprite rotated about its centre on a transparent ground (bicubic; the corners grow to fit)."""
    return sprite.rotate(degrees, resample=Image.BICUBIC, expand=True)


def clip_region(width, height, radius=36):
    """A transparent sprite of (width, height) with a rounded mask, to composite oversized pieces into so they are cut clean."""
    mask = Image.new("L", (width, height), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, width - 1, height - 1), radius=radius, fill=255)
    return mask


def magnifier(region, diameter, pal):
    """A round magnifier: the enlarged region in a circle, a brand ring and a short handle at the lower right."""
    ring = 12
    size = diameter + ring * 2
    handle = 90
    spr = Image.new("RGBA", (size + handle, size + handle), (0, 0, 0, 0))
    d = ImageDraw.Draw(spr)
    c = size // 2
    d.line((c + int(c * 0.7), c + int(c * 0.7), size + handle - 22, size + handle - 22), fill=pal["brand"] + (255,), width=34)
    d.ellipse((0, 0, size - 1, size - 1), fill=pal["brand"] + (255,))
    fit = ImageOps.fit(region.convert("RGB"), (diameter, diameter), Image.LANCZOS)
    mask = Image.new("L", (diameter, diameter), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, diameter - 1, diameter - 1), fill=255)
    spr.paste(fit, (ring, ring), mask)
    return spr


def background(pal):
    return Image.new("RGB", (W, H), pal["base"])


def first_frame_stats(img):
    """The picture measure the gate reads (ld-gate.ts): a 4-bin per channel histogram and a 32x32 grey thumbnail."""
    small = img.convert("RGB").resize((64, 114), Image.BILINEAR)
    hist = [0] * 64
    px = list(small.getdata())
    for r, g, b in px:
        hist[min(3, r // 64) * 16 + min(3, g // 64) * 4 + min(3, b // 64)] += 1
    n = float(len(px))
    thumb = list(img.convert("L").resize((32, 32), Image.BILINEAR).getdata())
    return {"hist": [round(v / n, 5) for v in hist], "thumb": thumb}


# ------------------------------------------------------------------ captions (own builder: even spacing)
CAP_PAD_X, CAP_PAD_Y = 36, 20
MARK_PAD = 4                    # the highlight reaches this far each side of its word, at the same x as the word


def build_pages_even(words, pal, size=SIZE_CAP):
    """Caption pages like notice.build_pages, but every word sits at the same place whether it is lit or not and the gap
    between words is one constant (a space plus the highlight's padding), so a lit word never touches its neighbours."""
    max_w = W - 2 * 40
    pages = []
    for grp in _group_words(words):
        sz = size
        while True:
            f = font("semi", sz)
            gap = f.getlength(" ") + 2 * MARK_PAD
            widths = [sum(f.getlength(w["text"]) for w in ln) + gap * (len(ln) - 1) for ln in grp]
            if max(widths) + CAP_PAD_X * 2 <= max_w or sz <= 34:
                break
            sz -= 2
        lhp = int(sz * 1.22)
        asc, dsc = f.getmetrics()
        pw = int(max(widths)) + CAP_PAD_X * 2
        ph = lhp * (len(grp) - 1) + asc + dsc + CAP_PAD_Y * 2
        spr = Image.new("RGBA", (pw, ph), (0, 0, 0, 0))
        d = ImageDraw.Draw(spr)
        d.rounded_rectangle((0, 0, pw - 1, ph - 1), radius=30, fill=tuple(pal["plate"]) + (245,))
        page = Page([w for ln in grp for w in ln], grp, sz)
        for li, ln in enumerate(grp):
            x = (pw - widths[li]) / 2
            base = CAP_PAD_Y + asc + li * lhp
            for w in ln:
                wl = f.getlength(w["text"])
                d.text((x, base), w["text"], font=f, fill=tuple(pal["panel_text"]) + (255,), anchor="ls")
                mk = Image.new("RGBA", (int(wl) + MARK_PAD * 2 + 2, asc + dsc + 8), (0, 0, 0, 0))
                md = ImageDraw.Draw(mk)
                md.rounded_rectangle((0, 0, mk.width - 1, mk.height - 1), radius=16, fill=tuple(pal["mark"]) + (255,))
                md.text((MARK_PAD + 1, 4 + asc), w["text"], font=f, fill=tuple(pal["mark_text"]) + (255,), anchor="ls")
                page.marks.append((text_sprite(mk), x - MARK_PAD - 1, base - asc - 4))
                x += wl + gap
        page.sprite = text_sprite(spr)
        pages.append(page)
    return pages


# ------------------------------------------------------------------ the shared pipeline
def captions(brief, pal, dur):
    cpal = {"plate": pal["plate"], "panel_text": pal["panel_text"], "mark": pal["mark"], "mark_text": pal["mark_text"]}
    pages = build_pages_even(brief["script"]["words"], cpal)
    return pages, page_windows(pages, dur)


def _draw_into(scene_draw, pages, wins, cv, t):
    scene_draw(cv, t)
    for p, (a, b) in zip(pages, wins):
        if a <= t < b:
            y = CAP_BOTTOM - p.sprite.height
            x = (W - p.sprite.width) // 2
            cv.put(p.sprite, x, y)
            cur = 0
            for j, w in enumerate(p.words):
                if w["start"] <= t:
                    cur = j
            mk, dx, dy = p.marks[cur]
            cv.put(mk, x + dx, y + dy)
            break


def drawers(scene_draw, pages, wins):
    """frame(t) and extent(t) from a scene drawer (cv, t) plus the captions."""

    def frame(t, base_img):
        cv = Canvas(base_img.copy())
        _draw_into(scene_draw, pages, wins, cv, t)
        return cv.im

    def extent(t):
        cv = Canvas(None)
        _draw_into(scene_draw, pages, wins, cv, t)
        return cv.box

    return frame, extent


class TextCanvas(Canvas):
    """A measuring canvas that also keeps the box of every sprite flagged as text (text_sprite)."""

    def __init__(self):
        super().__init__(None)
        self.texts = []

    def put(self, spr, x, y, a=1.0):
        if spr is None or a <= 0.02:
            return
        super().put(spr, x, y, a)
        if getattr(spr, "ld_text", False):
            _alpha, bb = _sprite_info(spr)
            x, y = int(x), int(y)
            self.texts.append((x + bb[0], y + bb[1], x + bb[2], y + bb[3]))

    def mark(self, x0, y0, x1, y1):
        super().mark(x0, y0, x1, y1)


# ------------------------------------------------------------------ the new render checks (pure, tested)
class CheckFailed(RenderError):
    """A render check failed: a render failure (code render_failed) that also names which check (stderr line CHECK <name>)."""

    def __init__(self, check):
        super().__init__("render_failed")
        self.check = check


def text_cut_off(boxes, windows, margin=EDGE_MARGIN):
    """True when any text box (x0, y0, x1, y1) is not wholly inside a window (x0, y0, x1, y1) shrunk by the margin,
    for any window the box is meant to be seen in. windows: the 9:16 frame and each crop."""
    for (bx0, by0, bx1, by1) in boxes:
        for (wx0, wy0, wx1, wy1) in windows:
            if by1 <= wy0 or by0 >= wy1:
                continue                # not in this window at all (a crop shows only part of the 9:16)
            if bx0 < wx0 + margin or bx1 > wx1 - margin or by0 < wy0 + margin or by1 > wy1 - margin:
                return True
    return False


def frame_windows(crops):
    out = [(0, 0, W, H)]
    for name, ch, _below in (("4x5", 1350, 0), ("1x1", 1080, 0)):
        off = crops[name]
        out.append((0, off, W, off + ch))
    return out


def non_base_share(img, base):
    """The share (0 to 1) of pixels that are not the base colour (a frame that is only the ground scores about 0)."""
    small = img.convert("RGB").resize((108, 192), Image.NEAREST)
    diff = ImageChops.difference(small, Image.new("RGB", small.size, tuple(base))).convert("L")
    px = list(diff.getdata())
    return sum(1 for v in px if v > 12) / len(px)


def logo_visible_share(src, plate):
    """The share of a logo's visible pixels whose contrast against its plate reaches LOGO_MIN_CONTRAST."""
    plate_rgb = DARK_PLATE if plate == "dark" else (255, 255, 255)
    lp = relative_luminance(*plate_rgb)
    seen = ok = 0
    small = src.convert("RGBA")
    small.thumbnail((96, 96))
    for r, g, b, a in small.getdata():
        if a < 128:
            continue
        seen += 1
        l = relative_luminance(r, g, b)
        hi, lo = max(l, lp), min(l, lp)
        if (hi + 0.05) / (lo + 0.05) >= LOGO_MIN_CONTRAST:
            ok += 1
    return ok / seen if seen else 0.0


def logo_unseen(path):
    """True when the logo at path would not be seen on the plate load_logo_plated gives it."""
    src = ImageOps.exif_transpose(Image.open(path)).convert("RGBA")
    return logo_visible_share(src, plate_of_image(src)) < LOGO_MIN_SHARE


# ------------------------------------------------------------------ the voice: starts at once, about -14 LUFS, no clipping
def lead_trim(first_start):
    """How much of the start of the voice file to cut so the first word lands at most VOICE_LEAD after frame one."""
    return max(0.0, float(first_start) - VOICE_LEAD)


def _json_tail(text):
    a = text.rfind("{")
    b = text.rfind("}")
    if a < 0 or b < a:
        return None
    try:
        return json.loads(text[a:b + 1])
    except ValueError:
        return None


def normalise_audio(src, dst, lead=0.0, lufs=LOUDNESS_LUFS, tp=LOUDNESS_TP):
    """Writes dst (wav): src from `lead` seconds in, two-pass loudnorm to `lufs` integrated with true peak <= tp (linear, so
    the voice is not squashed), then a limiter just under full scale. No music is ever added."""
    ss = ["-ss", "%.3f" % lead] if lead > 0 else []
    base = ["ffmpeg", "-y", "-hide_banner", "-nostats", "-loglevel", "info"]
    first = "loudnorm=I=%s:TP=%s:LRA=11:print_format=json" % (lufs, tp)
    r = run(base + ss + ["-i", src, "-af", first, "-f", "null", "-"], 300)
    st = _json_tail(r.stderr.decode("utf-8", "replace"))
    af = first.replace(":print_format=json", "")
    try:
        mi, mtp, mlra, mth, off = (float(st[k]) for k in ("input_i", "input_tp", "input_lra", "input_thresh", "target_offset"))
        if all(abs(v) < 200 for v in (mi, mtp, mlra, mth, off)):
            af += ":measured_I=%s:measured_TP=%s:measured_LRA=%s:measured_thresh=%s:offset=%s:linear=true" % (mi, mtp, mlra, mth, off)
    except (TypeError, KeyError, ValueError):
        pass                            # one pass (dynamic) when the measure is not usable
    r = run(base + ss + ["-i", src, "-af", af + ",alimiter=limit=0.89:level=disabled", "-ar", "48000", "-c:a", "pcm_s16le", dst], 300)
    if r.returncode != 0 or not os.path.isfile(dst):
        raise RenderError("ffmpeg_failed")
    return dst


def measure_loudness(path):
    """(integrated LUFS, true peak dBTP) of a file's audio, by ffmpeg ebur128."""
    r = run(["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"], 300)
    text = r.stderr.decode("utf-8", "replace")
    tail = text[text.rfind("Summary:"):] if "Summary:" in text else text
    i = re.search(r"\bI:\s+(-?[\d.]+|-inf)\s+LUFS", tail)
    pk = re.search(r"True peak:\s+Peak:\s+(-?[\d.]+|-inf)\s+dBFS", tail)
    f = lambda m: float(m.group(1)) if m and m.group(1) != "-inf" else -200.0
    return f(i), f(pk)


def shift_script(script, by):
    """The brief's script times moved earlier by `by` seconds (the voice file was cut by that much)."""
    if by <= 0:
        return script
    out = dict(script)
    out["words"] = [dict(w, start=max(0.0, float(w["start"]) - by), end=max(0.0, float(w["end"]) - by)) for w in script["words"]]
    out["lines"] = [dict(l, start=max(0.0, float(l["start"]) - by), **({"end": max(0.0, float(l["end"]) - by)} if "end" in l else {})) for l in script["lines"]]
    return out


def encode(brief, resolve, build):
    """build(brief, resolve, dur, pal) -> (scene_draw, scene_ids). Writes the three MP4s, poster, first frame, info."""
    audio_src = resolve(brief["audio"])
    out_dir = resolve(brief["out_dir"])
    if not os.path.isfile(audio_src):
        raise RenderError("missing_asset")
    for style in theme.FONT_FILES:
        try:
            font(style, 20)
        except theme.FontMissing:
            raise RenderError("missing_asset")
    if not has_audio(audio_src):
        raise RenderError("ffmpeg_failed")
    os.makedirs(out_dir, exist_ok=True)
    logo_rel = brief["brand"].get("logo")
    if logo_rel:
        try:
            unseen = logo_unseen(resolve(logo_rel))
        except Exception:
            unseen = False              # an unreadable logo is dropped by the scene builders (type only), not a check failure
        if unseen:
            raise CheckFailed("logo_unseen")
    first_word = brief["script"]["words"][0]["start"] if brief["script"]["words"] else (brief["script"]["lines"][0]["start"] if brief["script"]["lines"] else 0.0)
    lead = lead_trim(first_word)
    audio = normalise_audio(audio_src, os.path.join(out_dir, "voice-norm.wav"), lead)
    brief = dict(brief, script=shift_script(brief["script"], lead))
    dur = min(probe_duration(audio), 180.0)
    pal = palette_v2(brief["rgb"], brief["base_rgb"])
    scene_draw, scene_ids = build(brief, resolve, dur, pal)
    pages, wins = captions(brief, pal, dur)
    frame_with, extent = drawers(scene_draw, pages, wins)
    bg = background(pal)

    def frame(t):
        return frame_with(t, bg)

    y0, y1 = measure_extent(extent, dur)
    if y0 < 270 or y1 > 1250 + 40 or y1 - y0 > 1080 - 80:
        raise RenderError("render_failed")
    crops = pick_crops((y0, y1))
    # check: no text cut off at any edge of the frame or of either crop
    boxes = []
    for i in range(int(dur / 0.1) + 1):
        cv = TextCanvas()
        _draw_into(scene_draw, pages, wins, cv, min(dur, i * 0.1))
        boxes.extend(cv.texts)
    if text_cut_off(boxes, frame_windows(crops)):
        raise CheckFailed("text_cut_off")
    first0 = frame(0.0)
    if non_base_share(first0, pal["base"]) < FIRST_FRAME_MIN_SHARE:
        raise CheckFailed("first_frame_empty")
    prefix = brief["out_prefix"]
    outs = {k: os.path.join(out_dir, "%s_%s.mp4" % (prefix, k)) for k in OUT_SIZES}
    n = int(round(dur * 30))
    render_all(frame, n, audio, outs, n / 30.0, crops)
    first = frame(0.4)
    first.save(os.path.join(out_dir, "first-frame.png"))
    frame(min(2.0, dur / 2)).save(os.path.join(out_dir, "poster.png"))
    lufs, peak = measure_loudness(outs["9x16"])
    with open(os.path.join(out_dir, "render-info.json"), "w", encoding="utf-8") as fh:
        json.dump({"captions": len(pages), "scenes": scene_ids, "duration": round(n / 30.0, 2), "first_frame": first_frame_stats(first), "crops": crops,
                   "voice_lufs": round(lufs, 1), "voice_peak_dbtp": round(peak, 1), "voice_trim": round(lead, 2)}, fh)
    return crops


def ease_in_scene(t, t0, d=0.4):
    return ease_out(prog(t, t0, t0 + d))


def lens(page, target, scale=1.9, out_w=860, out_h=300):
    """The magnifier: the target region of the page enlarged into a rounded lens with a brand ring."""
    x0 = int(target["x"] * page.width)
    y0 = int(target["y"] * page.height)
    x1 = int((target["x"] + target["w"]) * page.width)
    y1 = int((target["y"] + target["h"]) * page.height)
    region = page.crop((x0, y0, max(x0 + 1, x1), max(y0 + 1, y1))).convert("RGB")
    w, h = fit_rect(region.width, region.height, out_w, out_h)
    w, h = min(out_w, int(w)), min(out_h, int(h))
    return region.resize((max(1, w), max(1, h)), Image.LANCZOS)


def clamp01(x):
    return 0.0 if x < 0 else 1.0 if x > 1 else x

