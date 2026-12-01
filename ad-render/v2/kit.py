"""v2 stills: the drawing kit (fonts, text that records itself, and the approved devices).

Ported from the ad kit's engine (theme.py fonts and text sprites, components.py shadows and pills) and the
approved paper builds (the two-card comparison, the report breakdown sheet with highlighted rows and a circled
total, the tenancy sheet, the pen-drawn two roads, the button). Nothing here carries copy or figures: every word
and number comes from the brief, every colour from palette.py.

Every piece of type is drawn through Sprite.text / Sprite.line_segs, which records the text, its role and its
pixel size and box. stills.py writes those records into the manifest, so the TypeScript gate can check the type
sizes (headline 70+, read 42+, label 34+, nothing under 32 on a 1080 frame), the brand, the label and the claims
on what was really drawn.
"""
import functools
import math
import os
import random

from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
FONT_DIR = os.path.join(os.path.dirname(HERE), "fonts")

FONTS = {
    "M": "InterDisplay-Medium.ttf",
    "S": "InterDisplay-SemiBold.ttf",
    "B": "InterDisplay-Bold.ttf",
    "I": "InstrumentSerif-Italic.ttf",
    # 1 Dec 2026: the kit's bold notice look (the 5b bold notice build): Anton on highlighter bars, Archivo for small lines
    "AN": "Anton-Regular.ttf",
    "AS": "Archivo-SemiBold.ttf",
    "AM": "Archivo-Medium.ttf",
}

# The kit's type minimums on a 1080-wide frame (PLAYBOOK section 2).
MIN_PX = {"headline": 70, "read": 42, "label": 34, "small": 32}


class FontMissing(Exception):
    pass


@functools.lru_cache(None)
def font(style, size):
    from PIL import ImageFont

    try:
        return ImageFont.truetype(os.path.join(FONT_DIR, FONTS[style]), int(size))
    except OSError as exc:
        raise FontMissing(style) from exc


def money(n):
    return "£{:,}".format(int(round(n)))


# ------------------------------------------------------------------ accent markup
def parse_accent(line):
    """'Tenant just *moved out*?' -> [('Tenant just ', False), ('moved out', True), ('?', False)]."""
    parts, cur, on = [], "", False
    for ch in line:
        if ch == "*":
            if cur:
                parts.append((cur, on))
            cur, on = "", not on
        else:
            cur += ch
    if cur:
        parts.append((cur, on))
    return parts


def plain(line):
    return line.replace("*", "")


# ------------------------------------------------------------------ sprites that record their type
class Sprite:
    """An RGBA picture plus the type drawn on it: [{text, role, px, box}] in its own pixels."""

    def __init__(self, w, h, fill=(0, 0, 0, 0)):
        self.im = Image.new("RGBA", (max(1, int(w)), max(1, int(h))), fill)
        self.texts = []

    @property
    def w(self):
        return self.im.width

    @property
    def h(self):
        return self.im.height

    def draw(self):
        return ImageDraw.Draw(self.im)

    def text(self, xy, s, style, size, fill, role, anchor="la"):
        d = self.draw()
        f = font(style, size)
        d.text(xy, s, font=f, fill=fill, anchor=anchor)
        box = d.textbbox(xy, s, font=f, anchor=anchor)
        self.texts.append({"text": s, "role": role, "px": int(size), "box": [int(v) for v in box]})

    def line_segs(self, x, baseline, segs, role, align="left"):
        """segs: [(text, style, size, colour)] on one baseline. Recorded as ONE line at its base size."""
        d = self.draw()
        width = sum(font(st, sz).getlength(t) for t, st, sz, _ in segs)
        x0 = x - width / 2 if align == "center" else x
        top, bottom = 1e9, -1e9
        for t, st, sz, c in segs:
            f = font(st, sz)
            d.text((x0, baseline), t, font=f, fill=c, anchor="ls")
            b = d.textbbox((x0, baseline), t, font=f, anchor="ls")
            top, bottom = min(top, b[1]), max(bottom, b[3])
            x0 += f.getlength(t)
        base = min(sz for _, st, sz, _ in segs if st != "I") if any(st != "I" for _, st, _, _ in segs) else segs[0][2]
        left = x - width / 2 if align == "center" else x
        self.texts.append({"text": "".join(t for t, _, _, _ in segs), "role": role, "px": int(base), "box": [int(left), int(top), int(left + width), int(bottom)]})

    def place(self, other, x, y, rot=0.0):
        """Paste another sprite at (x, y) (its top-left), optionally rotated; its type records move with it."""
        im = other.im
        dx = dy = 0
        if abs(rot) > 0.01:
            r = im.rotate(rot, resample=Image.BICUBIC, expand=True)
            dx, dy = (r.width - im.width) // 2, (r.height - im.height) // 2
            im = r
        self.im.alpha_composite(im, (int(x) - dx, int(y) - dy))
        for t in other.texts:
            b = t["box"]
            self.texts.append({**t, "box": [b[0] + int(x), b[1] + int(y), b[2] + int(x), b[3] + int(y)]})

    def place_center(self, other, cx, cy, rot=0.0):
        self.place(other, cx - other.w / 2, cy - other.h / 2, rot)


def seg_width(segs):
    return sum(font(st, sz).getlength(t) for t, st, sz, _ in segs)


def wrap(text, style, size, maxw):
    f = font(style, size)
    words, lines, cur = text.split(), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if f.getlength(t) <= maxw or not cur:
            cur = t
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def accent_segs(line, size, ink, accent, style="S"):
    """A headline line with its *accent* phrase in Instrument Serif italic, 1.22x (the kit's ratio)."""
    return [(t, "I" if on else style, int(size * 1.22) if on else size, accent if on else ink) for t, on in parse_accent(line)]


def wrap_accent(line, size, maxw, style="S"):
    """Wrap a line with *accent* markup into lines, keeping the accent phrase on one line."""
    parts = parse_accent(line)
    tokens = []
    for t, on in parts:
        if on:
            tokens.append(("*" + t.strip() + "*", t[:1] == " ", t[-1:] == " "))
        else:
            for i, w in enumerate(t.split(" ")):
                if w:
                    tokens.append((w, False, False))
    # rebuild with spaces, measuring each candidate line with real fonts
    lines, cur = [], ""
    for tok, _, _ in tokens:
        cand = (cur + " " + tok).strip() if cur else tok
        cand = cand.replace(" ?", "?").replace(" ,", ",").replace(" .", ".")
        if not cur or seg_width(accent_segs(cand, size, (0, 0, 0), (0, 0, 0), style)) <= maxw:
            cur = cand
        else:
            lines.append(cur)
            cur = tok
    if cur:
        lines.append(cur)
    return lines


def text_block(lines_markup, size, maxw, ink, accent, role, style="S", gap=1.2, align="center"):
    """Several lines (each may carry *accent*), wrapped to maxw, as one sprite."""
    rows = []
    for ln in lines_markup:
        rows.extend(wrap_accent(ln, size, maxw, style))
    lh = int(size * gap) + 6
    asc = int(size * 1.05)
    sp = Sprite(maxw + 40, lh * len(rows) + int(size * 0.28))
    for i, r in enumerate(rows):
        segs = accent_segs(r, size, ink, accent, style)
        if align == "center":
            sp.line_segs(sp.w / 2, asc + i * lh, segs, role, align="center")
        else:
            sp.line_segs(20, asc + i * lh, segs, role)
    return sp


def plain_block(text, style, size, maxw, colour, role, gap=1.32, align="center"):
    rows = wrap(text, style, size, maxw)
    lh = int(size * gap)
    sp = Sprite(maxw + 40, lh * len(rows) + int(size * 0.4))
    for i, r in enumerate(rows):
        if align == "center":
            sp.text((sp.w / 2, i * lh + lh / 2), r, style, size, colour, role, anchor="mm")
        else:
            sp.text((20, i * lh + lh / 2), r, style, size, colour, role, anchor="lm")
    return sp


# ------------------------------------------------------------------ paper, shadow
def paper_bg(W, H, pal, seed=5):
    """The kit's warm paper: a faint grain and the brand-colour rule along the top."""
    page = pal.get("page", pal["paper"])
    im = Image.new("RGB", (W, H), page)
    rnd = random.Random(seed)
    n = Image.new("L", (W // 3, H // 3))
    n.putdata([128 + int(rnd.gauss(0, 9)) for _ in range(n.width * n.height)])
    n = n.resize((W, H), Image.BICUBIC).filter(ImageFilter.GaussianBlur(1.2))
    grain = tuple(max(0, c - 13) for c in page)
    im = Image.composite(Image.new("RGB", (W, H), grain), im, n.point(lambda v: max(0, v - 128) * 2))
    ImageDraw.Draw(im).rectangle((0, 0, W, 14), fill=pal["brand"])
    return im.convert("RGBA")


def drop_shadow(sp, blur=22, off=14, a=70):
    """A soft warm shadow under a sprite (its records move with it)."""
    pad = int(blur * 1.6)
    out = Sprite(sp.w + pad * 2, sp.h + pad * 2 + off)
    m = Image.new("L", out.im.size, 0)
    m.paste(sp.im.split()[3].point(lambda v: v * a // 255), (pad, pad + off))
    sh = Image.new("RGBA", out.im.size, (60, 48, 30, 255))
    sh.putalpha(m.filter(ImageFilter.GaussianBlur(blur)))
    out.im.alpha_composite(sh)
    out.place(sp, pad, pad)
    return out


def vstack(items, gap_px):
    """items: [(sprite, gap_before)] stacked and centred. Returns one sprite."""
    w = max(s.w for s, _ in items)
    h = sum(s.h for s, _ in items) + sum(g for _, g in items[1:])
    out = Sprite(w, h)
    y = 0
    for i, (s, g) in enumerate(items):
        if i > 0:
            y += g
        out.place(s, (w - s.w) // 2, y)
        y += s.h
    return out


# ------------------------------------------------------------------ brand header
def header(pal, company, logo):
    """The customer's logo (when there is one) beside their company name: on every ad."""
    if logo is None:
        f = font("S", 42)
        w = int(f.getlength(company)) + 20
        t = Sprite(w, 64)
        t.text((w / 2, 32), company, "S", 42, pal.get("page_strong", pal["deep"]), "label", anchor="mm")
        return t
    lg = logo.copy()
    lg.thumbnail((300, 64), Image.LANCZOS)
    f = font("S", 34)
    tw = int(f.getlength(company))
    w = lg.width + 22 + tw + 10
    h = max(lg.height, 50)
    t = Sprite(w, h)
    t.im.alpha_composite(lg, (0, (h - lg.height) // 2))
    t.text((lg.width + 22, h / 2), company, "S", 34, pal.get("on_page2", pal["ink2"]), "label", anchor="lm")
    return t


def scaled(sp, k):
    """A sprite resized by k, its type records scaled with it (so the type check sees the real size)."""
    if abs(k - 1) < 0.005:
        return sp
    out = Sprite(sp.w * k, sp.h * k)
    out.im = sp.im.resize((max(1, int(sp.w * k)), max(1, int(sp.h * k))), Image.LANCZOS)
    out.texts = [{**t, "px": int(round(t["px"] * k)), "box": [int(v * k) for v in t["box"]]} for t in sp.texts]
    return out


# ------------------------------------------------------------------ the two cards
def compare_card(pal, title, amount, unit, sub, hot, w=465, h=420):
    """One side of the comparison: white for the tenant side, the deep brand colour for the short-term let."""
    sp = Sprite(w, h)
    d = sp.draw()
    if hot:
        d.rounded_rectangle((0, 0, w - 1, h - 1), radius=28, fill=pal["deep"])
    else:
        d.rounded_rectangle((0, 0, w - 1, h - 1), radius=28, fill=(255, 255, 255), outline=pal["rule"], width=3)
    k = min(1.0, w / 465, h / 400)
    cx = w / 2
    sp.text((cx, h * 0.15), title, "S", max(34, int(38 * k)), pal["on_deep2"] if hot else pal["accent"], "label", anchor="mm")
    big = max(70, int(100 * k))
    while font("B", big).getlength(money(amount)) > w - 40 and big > 70:
        big -= 2
    sp.text((cx, h * 0.41), money(amount), "B", big, pal["light"] if hot else pal["ink"], "headline", anchor="mm")
    sp.text((cx, h * 0.61), unit, "S", max(34, int(40 * k)), pal["on_deep"] if hot else pal["ink"], "label", anchor="mm")
    rows = wrap(sub, "M", max(34, int(34 * k)), w - 50)
    for i, ln in enumerate(rows[:2]):
        sp.text((cx, h * 0.78 + i * max(34, int(34 * k)) * 1.25), ln, "M", max(34, int(34 * k)), pal["on_deep2"] if hot else pal["ink2"], "label", anchor="mm")
    return sp


def cards_pair(pal, left, right, width, h):
    """The two cards side by side (or the short-term let card alone when there is no tenant figure)."""
    if left is None:
        c = compare_card(pal, right["title"], right["amount"], right["unit"], right["sub"], True, w=int(width * 0.62), h=h)
        return drop_shadow(c, 16, 8, 45)
    gap = 30
    cw = (width - gap) // 2
    a = drop_shadow(compare_card(pal, left["title"], left["amount"], left["unit"], left["sub"], False, w=cw, h=h), 16, 8, 45)
    b = drop_shadow(compare_card(pal, right["title"], right["amount"], right["unit"], right["sub"], True, w=cw, h=h), 16, 8, 45)
    pad = a.w - cw  # the shadow's margin on both sides
    out = Sprite(a.w + b.w + gap - pad, max(a.h, b.h))
    out.place(a, 0, 0)
    out.place(b, a.w + gap - pad, 0)
    return out


# ------------------------------------------------------------------ the report breakdown, redrawn natively
def pen_ellipse(d, cx, cy, rx, ry, colour, width=7):
    pts = []
    for j in range(61):
        a = -math.pi / 2 + j / 60 * 2.12 * math.pi
        wob = 1 + 0.03 * math.sin(j * 0.7)
        pts.append((cx + rx * wob * math.cos(a), cy + ry * wob * math.sin(a)))
    d.line(pts, fill=colour, width=width, joint="curve")


def breakdown_sheet(pal, title, rows, stamp, w=940, row_px=38):
    """The report's 'where every pound goes' table, drawn natively from the example figures: a sheet with a
    header, highlighted cost rows and the total in the brand colour with a pen circle round it."""
    rh = int(row_px * 1.85)
    head = int(row_px * 2.4)
    h = head + rh * len(rows) + 40
    sp = Sprite(w, h)
    d = sp.draw()
    d.rounded_rectangle((0, 0, w - 1, h - 1), radius=18, fill=(255, 255, 253), outline=pal["rule"], width=2)
    sp.text((36, head * 0.5), title, "S", row_px, pal["ink"], "label", anchor="lm")
    # the "Example report" tag, top right
    f = font("S", 32)
    tw = int(f.getlength(stamp)) + 36
    d.rounded_rectangle((w - 36 - tw, head * 0.5 - 26, w - 36, head * 0.5 + 26), radius=26, fill=pal["tint"])
    sp.text((w - 36 - tw / 2, head * 0.5), stamp, "S", 32, pal["deep"], "small", anchor="mm")
    d.line((36, head - 6, w - 36, head - 6), fill=pal["rule"], width=2)
    y = head + 10
    total_box = None
    for r in rows:
        kind = r.get("kind", "cost")
        if kind == "total":
            d.rounded_rectangle((20, y + 4, w - 20, y + rh - 4), radius=12, fill=pal["deep"])
            ink, ink2 = pal["on_deep"], pal["on_deep"]
        elif kind == "cost":
            d.rounded_rectangle((20, y + 6, w - 20, y + rh - 6), radius=10, fill=pal["tint"])
            ink, ink2 = pal["ink"], pal["ink"]
        else:
            ink, ink2 = pal["ink"], pal["ink"]
        style = "B" if kind == "total" else "M"
        sp.text((44, y + rh / 2), r["label"], style, row_px, ink, "label" if row_px < 42 else "read", anchor="lm")
        amt = ("−" if kind == "cost" else "") + money(r["amount"])
        sp.text((w - 44, y + rh / 2), amt, "B" if kind == "total" else "S", row_px, ink2, "label" if row_px < 42 else "read", anchor="rm")
        if kind == "total":
            aw = font("B", row_px).getlength(amt)
            total_box = (w - 44 - aw / 2, y + rh / 2, aw / 2 + 34, rh / 2 + 10)
        y += rh
    if total_box:
        pen_ellipse(d, total_box[0], total_box[1], total_box[2], total_box[3], pal["accent"] if pal["accent"] != pal["deep"] else pal["light"])
    return sp


# ------------------------------------------------------------------ props (hook objects)
def tenancy_sheet(pal, scrawl=None):
    """A tenancy agreement on a sheet: 'Term 12 months', the signature line (the kit's angle-5 object)."""
    w, h = 480, 500
    sp = Sprite(w, h)
    d = sp.draw()
    d.rectangle((0, 0, w - 1, h - 1), fill=(255, 255, 253), outline=pal["rule"], width=2)
    sp.text((36, 64), "Tenancy agreement", "S", 38, pal["ink"], "label", anchor="ls")
    d.line((36, 86, w - 36, 86), fill=pal["rule"], width=3)
    for i, ln in enumerate([0.88, 0.72, 0.92]):
        d.rounded_rectangle((36, 112 + i * 28, 36 + (w - 72) * ln, 124 + i * 28), radius=6, fill=(232, 229, 220))
    sp.text((36, 242), "Term", "M", 34, pal["ink2"], "label", anchor="ls")
    sp.text((36, 318), "12 months", "B", 70, pal["ink"], "headline", anchor="ls")
    if scrawl:
        d.line((28, 292, 36 + font("B", 70).getlength("12 months") + 14, 286), fill=pal["accent"], width=10)
        sp.text((32, 392), scrawl, "I", 62, pal["accent"], "label", anchor="ls")
    else:
        for i, ln in enumerate([0.8, 0.55]):
            d.rounded_rectangle((36, 362 + i * 28, 36 + (w - 72) * ln, 374 + i * 28), radius=6, fill=(232, 229, 220))
    sp.text((36, 470), "Sign here", "M", 32, pal["ink2"], "small", anchor="ls")
    d.line((196, 472, w - 36, 472), fill=pal["ink2"], width=3)
    return sp


def rules_sheet(pal):
    """A letter about the renting rules changing: a heading, ruled lines and a highlighted line."""
    w, h = 480, 500
    sp = Sprite(w, h)
    d = sp.draw()
    d.rectangle((0, 0, w - 1, h - 1), fill=(255, 255, 253), outline=pal["rule"], width=2)
    sp.text((36, 64), "Renting rules", "S", 40, pal["ink"], "label", anchor="ls")
    sp.text((36, 110), "What changes", "M", 34, pal["ink2"], "label", anchor="ls")
    d.line((36, 132, w - 36, 132), fill=pal["rule"], width=3)
    for i, ln in enumerate([0.9, 0.76, 0.86, 0.5, 0.92, 0.7]):
        y = 162 + i * 40
        if i == 2:
            d.rectangle((30, y - 14, 36 + (w - 72) * 0.95, y + 24), fill=pal["tint"])
        d.rounded_rectangle((36, y, 36 + (w - 72) * ln, y + 12), radius=6, fill=(225, 222, 212))
    sp.text((36, 460), "New rules", "B", 44, pal["accent"], "label", anchor="ls")
    return sp


def away_card(pal):
    """A calendar card for a home while the owner is away: guest stays booked, the owner's own weeks marked."""
    w, h = 560, 450
    sp = Sprite(w, h)
    d = sp.draw()
    d.rounded_rectangle((0, 0, w - 1, h - 1), radius=30, fill=(255, 255, 255), outline=pal["rule"], width=2)
    sp.text((40, 62), "While you're away", "S", 40, pal["ink"], "label", anchor="ls")
    d.line((40, 86, w - 40, 86), fill=pal["rule"], width=2)
    cell, gap, x0, y0 = 60, 10, 46, 106
    for r in range(4):
        for c in range(7):
            x, y = x0 + c * (cell + gap), y0 + r * (cell + gap)
            idx = r * 7 + c
            if r == 3 and c >= 3:
                fill = pal["brand"]
            elif idx % 9 in (1, 2, 3, 5, 6):
                fill = pal["tint"]
            else:
                fill = (243, 242, 236)
            d.rounded_rectangle((x, y, x + cell, y + cell), radius=12, fill=fill)
    d.rounded_rectangle((46, 392, 76, 422), radius=8, fill=pal["tint"])
    sp.text((88, 407), "Guests", "M", 34, pal["ink2"], "label", anchor="lm")
    d.rounded_rectangle((290, 392, 320, 422), radius=8, fill=pal["brand"])
    sp.text((332, 407), "Your weeks", "M", 34, pal["ink2"], "label", anchor="lm")
    return sp


def bez(p0, p1, p2, p3, n=40):
    return [((1 - t) ** 3 * p0[0] + 3 * (1 - t) ** 2 * t * p1[0] + 3 * (1 - t) * t ** 2 * p2[0] + t ** 3 * p3[0],
             (1 - t) ** 3 * p0[1] + 3 * (1 - t) ** 2 * t * p1[1] + 3 * (1 - t) * t ** 2 * p2[1] + t ** 3 * p3[1]) for t in [i / n for i in range(n + 1)]]


def roads(pal, left_label, right_label):
    """The pen line that forks into two roads (the kit's angle-5 device), labelled."""
    w, h = 400, 470
    sp = Sprite(w, h)
    d = sp.draw()
    trunk = [(w / 2, 10 + i * 6) for i in range(21)]
    left = bez((w / 2, 130), (w / 2, 210), (w * 0.24, 210), (w * 0.24, 310))
    right = bez((w / 2, 130), (w / 2, 210), (w * 0.76, 210), (w * 0.76, 310))
    ink, ink2, accent = pal.get("on_page", pal["ink"]), pal.get("on_page2", pal["ink2"]), pal.get("page_accent", pal["accent"])
    for pts, c in ((trunk, ink), (left, ink2), (right, accent)):
        d.line(pts, fill=c, width=10, joint="curve")
        for q in (pts[0], pts[-1]):
            d.ellipse((q[0] - 5, q[1] - 5, q[0] + 5, q[1] + 5), fill=c)
    for x, lbl, c in ((w * 0.24, left_label, ink2), (w * 0.76, right_label, accent)):
        for i, l in enumerate(wrap(lbl, "S", 34, 170)):
            sp.text((x, 360 + i * 44), l, "S", 34, c, "label", anchor="mm")
    return sp


def report_sheet(pal, stamp, items, bars):
    """An income report page drawn natively: a 12-month forecast as bars (no numbers) and what it covers, ticked."""
    w, h = 900, 680
    sp = Sprite(w, h)
    d = sp.draw()
    d.rounded_rectangle((0, 0, w - 1, h - 1), radius=22, fill=(255, 255, 253), outline=pal["rule"], width=2)
    sp.text((40, 66), "Income report", "S", 42, pal["ink"], "read", anchor="ls")
    f = font("S", 32)
    tw = int(f.getlength(stamp)) + 36
    d.rounded_rectangle((w - 40 - tw, 30, w - 40, 82), radius=26, fill=pal["tint"])
    sp.text((w - 40 - tw / 2, 56), stamp, "S", 32, pal["deep"], "small", anchor="mm")
    d.line((40, 98, w - 40, 98), fill=pal["rule"], width=2)
    # bars
    vals = [max(0.08, min(1.0, float(v))) for v in (bars or [0.5, 0.55, 0.62, 0.7, 0.8, 0.9, 1.0, 0.98, 0.82, 0.7, 0.58, 0.6])][:12]
    bw, bg, bx, by, bh = 52, 16, 48, 130, 180
    for i, v in enumerate(vals):
        x = bx + i * (bw + bg)
        d.rounded_rectangle((x, by + bh * (1 - v), x + bw, by + bh), radius=8, fill=pal["brand"] if v >= max(vals) - 1e-6 else pal["tint"])
    sp.text((40, by + bh + 48), "12-month forecast", "M", 32, pal["ink2"], "small", anchor="ls")
    y = by + bh + 92
    for it in items[:4]:
        cx, cy = 62, y + 22
        d.ellipse((cx - 22, cy - 22, cx + 22, cy + 22), fill=pal["deep"])
        d.line([(cx - 10, cy + 1), (cx - 3, cy + 9), (cx + 11, cy - 8)], fill=(255, 255, 255), width=6, joint="curve")
        sp.text((104, cy), it, "M", 36, pal["ink"], "label", anchor="lm")
        y += 64
    return sp


def report_cover(pal, company, stamp):
    """The cover of the free income report, in the customer's name (the offer card's object)."""
    w, h = 360, 470
    sp = Sprite(w, h)
    d = sp.draw()
    d.rounded_rectangle((0, 0, w - 1, h - 1), radius=18, fill=(255, 255, 253), outline=pal["rule"], width=2)
    d.rounded_rectangle((1, 1, w - 2, 44), radius=18, fill=pal["brand"])
    d.rectangle((2, 16, w - 3, 46), fill=(255, 255, 253))
    sp.text((32, 84), "Income", "B", 48, pal["ink"], "label", anchor="ls")
    sp.text((32, 136), "report", "B", 48, pal["ink"], "label", anchor="ls")
    for i, ln in enumerate(wrap(company, "M", 34, w - 64)[:2]):
        sp.text((32, 190 + i * 42), ln, "M", 34, pal["ink2"], "label", anchor="ls")
    vals = [0.5, 0.58, 0.66, 0.78, 0.9, 1.0, 0.94, 0.76, 0.62]
    for i, v in enumerate(vals):
        x = 32 + i * 33
        d.rounded_rectangle((x, 392 - 120 * v, x + 22, 392), radius=6, fill=pal["brand"] if v == 1.0 else pal["tint"])
    sp.text((32, 446), stamp, "S", 32, pal["deep"], "small", anchor="ls")
    return sp


def pill(pal, text, size=40, maxw=940):
    """The call-to-action button: white type on the deep brand colour."""
    rows = wrap(text, "S", size, maxw - 100)
    lh = int(size * 1.4)
    w = int(max(font("S", size).getlength(r) for r in rows)) + 100
    h = lh * len(rows) + int(size * 1.1)
    sp = Sprite(w, h)
    sp.draw().rounded_rectangle((0, 0, w - 1, h - 1), radius=min(h // 2, 56), fill=pal.get("btn", pal["deep"]))
    for i, r in enumerate(rows):
        sp.text((w / 2, int(size * 0.55) + lh * i + lh / 2), r, "S", size, pal.get("on_btn", pal["on_deep"]), "read" if size >= 42 else "label", anchor="mm")
    return drop_shadow(sp, 14, 8, 50)


# ------------------------------------------------------------------ 30 Nov 2026: the tellings' own pieces
def big_block(pal, big, w=900, k=1.0):
    """One big take-home number on a deep brand-colour block (the kit's bold-blocks device): the amount, then its
    unit and caption. Used by photo_big (the big telling, or the quietest month) and the carousel's 'big'/'quiet'."""
    size = max(110, int(170 * k))
    num = money(big["amount"])
    while font("B", size).getlength(num) > w - 80 and size > 110:
        size -= 4
    cap = big["unit"] + ", " + big["caption"]
    rows = wrap(cap, "S", 40, w - 100)
    h = int(size * 1.15) + 60 + len(rows) * 54 + 40
    sp = Sprite(w, h)
    sp.draw().rounded_rectangle((0, 0, w - 1, h - 1), radius=34, fill=pal["deep"])
    sp.text((w / 2, 40 + size * 0.55), num, "B", size, pal["light"], "headline", anchor="mm")
    for i, r in enumerate(rows):
        sp.text((w / 2, 40 + size * 1.15 + 30 + i * 54), r, "S", 40, pal["on_deep"], "label", anchor="mm")
    return drop_shadow(sp, 16, 8, 45)


MONTHS = ("J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D")


def year_card(pal, bars, title="Bookings, month by month", stamp=None, mark_low=False, w=900, h=520):
    """The example's 12-month shape on a white card: twelve bars (no numbers), the month initials under them, the
    busiest month in the brand colour (or, with mark_low, the quietest one). The 'year' telling's own picture."""
    vals = [max(0.06, min(1.0, float(v))) for v in bars][:12]
    sp = Sprite(w, h)
    d = sp.draw()
    d.rounded_rectangle((0, 0, w - 1, h - 1), radius=26, fill=(255, 255, 253), outline=pal["rule"], width=2)
    sp.text((40, 66), title, "S", 40, pal["ink"], "label", anchor="ls")
    if stamp:
        f = font("S", 32)
        tw = int(f.getlength(stamp)) + 36
        d.rounded_rectangle((w - 40 - tw, 30, w - 40, 82), radius=26, fill=pal["tint"])
        sp.text((w - 40 - tw / 2, 56), stamp, "S", 32, pal["deep"], "small", anchor="mm")
    d.line((40, 98, w - 40, 98), fill=pal["rule"], width=2)
    gap = 14
    bw = (w - 80 - gap * 11) / 12
    by, bh = 130, h - 230
    pick = vals.index(min(vals)) if mark_low else vals.index(max(vals))
    for i, v in enumerate(vals):
        x = 40 + i * (bw + gap)
        fill = pal["brand"] if i == pick else pal["tint"]
        d.rounded_rectangle((x, by + bh * (1 - v), x + bw, by + bh), radius=10, fill=fill)
        sp.text((x + bw / 2, by + bh + 40), MONTHS[i], "M", 32, pal["ink2"], "small", anchor="mm")
    return sp
