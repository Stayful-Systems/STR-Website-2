"""v2 stills: the ad kit's own frame designs, ported (Zac, 1 Dec 2026: "use the ads in my kit").

Each design is a port of a named, approved frame in the ad kit, drawn in the customer's colour and logo, never the kit's own:

    big        outputs/B002 (C09): a pale wash, the logo top left, ONE giant number, two short lines under it, nothing else
    big0       the same with "£0" (B002's hook: "On the market? Sitting empty.")
    ledger     outputs/B008 (C10): a near-black page, a left-aligned receipt, every cost line taken off, the take-home last
    race       the kit's bold notice build (C02, the Winner): Anton on the brand colour, a horizontal BAR RACE, rent from a
               tenant against the short-term let
    bars       the bold notice build's hook and CTA frames: Anton on highlighter bars, left aligned, over the customer's
               own photo when there is one, else a pale wash of their colour

One idea per frame, big type, a lot of space: what the kit's finals have and the earlier customer stills did not. Every
piece of type is drawn through Sprite.text / line_segs, so the gate sees it (sizes, label, figures, claims).
"""
from PIL import Image, ImageDraw, ImageFilter

from kit import Sprite, font, money, wrap, pill, plain_block, drop_shadow
from palette import mix, pick_text, WHITE, BLACK

SIZES = {"1x1": (1080, 1080), "4x5": (1080, 1350), "9x16": (1080, 1920), "9x16v": (1080, 1920)}
# "9x16v": the video frame (kit_video.py). The captions sit under it (to y=1250), so its content stops at y=1060.
SAFE = {"1x1": (60, 1030), "4x5": (70, 1290), "9x16": (290, 1240), "9x16v": (290, 1060)}


def _ease(p):
    """Ease out (cubic) of a progress 0..1; 1 is the finished frame the stills draw."""
    p = 0.0 if p < 0 else 1.0 if p > 1 else p
    return 1 - (1 - p) ** 3
LEFT = 64


def wash(W, H, pal):
    """B002's pale wash: the brand colour very pale, lighter towards the bottom."""
    top = mix(pal["brand"], WHITE, 0.86)
    bottom = mix(pal["brand"], WHITE, 0.94)
    im = Image.new("RGB", (W, H), top)
    g = Image.linear_gradient("L").resize((W, H))
    im.paste(Image.new("RGB", (W, H), bottom), (0, 0), g)
    return im.convert("RGBA")


def night(W, H, pal):
    """B008's near-black page, tinted with the brand colour."""
    return Image.new("RGBA", (W, H), mix(pal["deep"], BLACK, 0.62) + (255,))


def brand_mark(sp, x, y, pal, company, logo, on_dark=False, tagline=None):
    """The logo (or the company name) top left, and a small line under it (the kit's 'Short-let management…' line)."""
    ink = (236, 240, 236) if on_dark else pal["deep"]
    ink2 = (196, 204, 198) if on_dark else (70, 78, 72)
    if logo is not None:
        lg = logo.copy()
        lg.thumbnail((320, 72), Image.LANCZOS)
        sp.im.alpha_composite(lg, (int(x), int(y)))
        sp.text((x + lg.width + 18, y + lg.height / 2), company, "S", 36, ink, "label", anchor="lm")
        y += max(lg.height, 50) + 14
    else:
        sp.text((x, y), company, "S", 44, ink, "label", anchor="lt")
        y += 60
    if tagline:
        sp.text((x, y), tagline, "M", 34, ink2, "label", anchor="lt")
        y += 48
    return y


def _fit_size(text, style, size, maxw, floor):
    while font(style, size).getlength(text) > maxw and size > floor:
        size -= 4
    return size


# ------------------------------------------------------------------ B002: one big number
def big(b, pal, logo, size, amount, lines, sub=None, cta=True, p=1.0):
    W, H = SIZES[size]
    y0, y1 = SAFE[size]
    sp = Sprite(W, H)
    sp.im = wash(W, H, pal)
    y = brand_mark(sp, LEFT, y0, pal, b["brand"]["company"], logo, tagline=b.get("tagline"))
    sp.text((LEFT, y), b["label"], "M", 34, (70, 78, 72), "label", anchor="lt")
    num = money(amount)
    ns = _fit_size(num, "B", {"1x1": 230, "4x5": 260, "9x16": 260, "9x16v": 220}[size], W - 120, 150)
    block_h = int(ns * 1.05) + len(lines) * 84 + (60 if sub else 0) + (150 if cta else 0)
    top = max(y + 70, y0 + (y1 - y0 - block_h) // 2 + 30)
    e = _ease(p)
    if e >= 0.999:
        sp.text((W / 2, top + ns * 0.52), num, "B", ns, (24, 30, 26), "headline", anchor="mm")
    else:
        # the video: the number lands (grows from 70% and fades in); never a different amount on the way
        sz = max(20, int(ns * (0.7 + 0.3 * e)))
        ink = mix((24, 30, 26), mix(pal["brand"], WHITE, 0.86), 1 - e)
        sp.text((W / 2, top + ns * 0.52), num, "B", sz, ink, "headline", anchor="mm")
    yy = top + int(ns * 1.05) + 20
    for ln in lines:
        ls = _fit_size(ln, "S", 60, W - 140, 44)
        sp.text((W / 2, yy), ln, "S", ls, (24, 30, 26), "read", anchor="mt")
        yy += 84
    if sub:
        ss = _fit_size(sub, "M", 40, W - 140, 34)
        sp.text((W / 2, yy), sub, "M", ss, (70, 78, 72), "label", anchor="mt")
        yy += 60
    if cta:
        p = pill(pal, b["copy"]["photo_compare"]["cta"], 44, W - 160)
        sp.place(p, (W - p.w) // 2, min(yy + 30, y1 - p.h))
    return sp


# ------------------------------------------------------------------ B008: the receipt
def ledger(b, pal, logo, size, cta=True, p=1.0):
    W, H = SIZES[size]
    y0, y1 = SAFE[size]
    sp = Sprite(W, H)
    sp.im = night(W, H, pal)
    light, light2, rule = (244, 246, 243), (190, 198, 192), (70, 80, 74)
    y = brand_mark(sp, LEFT, y0, pal, b["brand"]["company"], logo, on_dark=True)
    sp.text((LEFT, y + 10), b["figures"]["breakdown"]["title"], "S", 60, light, "headline" if 60 >= 70 else "read", anchor="lt")
    y += 92
    sp.text((LEFT, y), b["label"], "M", 34, light2, "label", anchor="lt")
    y += 70
    rows = b["figures"]["breakdown"]["rows"]
    rh = {"1x1": 92, "4x5": 112, "9x16": 108, "9x16v": 96}[size]
    d = sp.draw()
    shown = len(rows) if p >= 1 else int(len(rows) * max(0.0, p)) + 1
    for r in rows[:shown]:
        total = r["kind"] == "total"
        if total:
            d.line((LEFT, y - 8, W - LEFT, y - 8), fill=light2, width=3)
        lbl = r["label"]
        amt = ("−" if r["kind"] == "cost" else "") + money(r["amount"]) + ("/mo" if r["kind"] in ("gross", "total") else "")
        sp.text((LEFT, y + rh / 2), lbl, "S" if total else "M", 54 if total else 44, light if total else light2, "read", anchor="lm")
        sp.text((W - LEFT, y + rh / 2), amt, "B" if total else "S", 64 if total else 50, light, "read", anchor="rm")
        y += rh
        if not total:
            d.line((LEFT, y - 2, W - LEFT, y - 2), fill=rule, width=2)
    left = b["figures"]["left"]
    if p < 1:
        cta = False
        left = None
    if left and left["amount"] > 0:
        y += 16
        sp.text((W / 2, y), "vs " + money(left["amount"]) + "/mo " + left["title"].lower(), "M", 36, light2, "label", anchor="mt")
        y += 60
    if cta:
        p = pill({**pal, "btn": mix(pal["brand"], WHITE, 0.75), "on_btn": pick_text(mix(pal["brand"], WHITE, 0.75))}, b["copy"]["photo_compare"]["cta"], 44, W - 160)
        sp.place(p, (W - p.w) // 2, min(y + 40, y1 - p.h))
    return sp


# ------------------------------------------------------------------ 5b: the bar race
def race(b, pal, logo, size, empty=False, cta=True, p=1.0):
    W, H = SIZES[size]
    y0, y1 = SAFE[size]
    sp = Sprite(W, H)
    bg = pal["deep"]
    sp.im = Image.new("RGBA", (W, H), bg + (255,))
    on = pick_text(bg)
    tint = mix(pal["brand"], WHITE, 0.72)
    tint2 = mix(pal["brand"], WHITE, 0.5)
    y = brand_mark(sp, LEFT, y0, pal, b["brand"]["company"], logo, on_dark=on == WHITE)
    f = b["figures"]
    left = (f.get("empty") if empty else f["left"]) or {"title": "Rent from a tenant", "amount": 0, "sub": ""}
    right = f["right"]
    top = y + {"1x1": 40, "4x5": 90, "9x16": 90, "9x16v": 30}[size]
    sp.text((LEFT, top), "As a short-term let:", "AN", 96, tint, "headline", anchor="lt")
    top += 136
    sp.text((LEFT, top), b["label"], "M", 34, mix(on, bg, 0.25), "label", anchor="lt")
    top += 76
    maxw = W - LEFT * 2
    d = sp.draw()
    for k, (title, amt, colour, sub) in enumerate( ((left["title"], left["amount"], tint2, left.get("sub", "")), (right["title"], right["amount"], tint, right.get("sub", "")))):
        # the video: the tenant bar runs out first, then the short-term let's; each amount shows once its bar is out
        pk = 1.0 if p >= 1 else _ease((p - 0.45 * k) / 0.55)
        sp.text((LEFT, top), title, "AS", 42, on, "read", anchor="lt")
        top += 62
        bw = int(maxw * (amt / max(1, right["amount"])) * pk) if amt > 0 else 0
        bh = 112
        if bw > 0:
            d.rectangle((LEFT, top, LEFT + bw, top + bh), fill=colour)
        lab = money(amt)
        inside = bw > font("AN", 96).getlength(lab) + 60
        if pk >= 0.999 or amt == 0:
            sp.text((LEFT + bw - 24 if inside else LEFT + bw + 24, top + bh / 2), lab, "AN", 96, pick_text(colour) if inside else on, "headline", anchor="rm" if inside else "lm")
        top += bh + 14
        if sub:
            sp.text((LEFT, top), "a month, " + sub, "M", 36, mix(on, bg, 0.2), "label", anchor="lt")
            top += 74
    if cta and p >= 1:
        btn = pill({**pal, "btn": tint, "on_btn": pick_text(tint)}, b["copy"]["photo_compare"]["cta"], 44, W - 160)
        sp.place(btn, (W - btn.w) // 2, min(top + 30, y1 - btn.h))
    return sp


# ------------------------------------------------------------------ 5b: Anton on highlighter bars
def _bar(text, size, bg, fg, style="AN", padx=26, pady=14):
    f = font(style, size)
    asc, dsc = f.getmetrics()
    w = int(f.getlength(text)) + padx * 2
    h = (asc + dsc) + pady * 2 - (int(size * 0.18) if style == "AN" else 0)
    sp = Sprite(w, h)
    sp.draw().rectangle((0, 0, w - 1, h - 1), fill=bg)
    sp.text((padx, h / 2), text, style, size, fg, "headline" if size >= 70 else ("read" if size >= 42 else "label"), anchor="lm")
    return sp


def _cover(photo, W, H, zoom=1.0):
    iw, ih = photo.size
    r = max(W / iw, H / ih) * max(1.0, zoom)
    cw, ch = W / r, H / r
    x0, y0 = (iw - cw) / 2, (ih - ch) / 2
    return photo.crop((int(x0), int(y0), int(x0 + cw), int(y0 + ch))).resize((W, H), Image.BICUBIC).convert("RGBA")


def bars(b, pal, logo, size, lines, photo=None, cta=False, small=None, zoom=1.0):
    """Hook or CTA in the bold notice look: up to four Anton lines on bars, left aligned, low in the frame."""
    W, H = SIZES[size]
    y0, y1 = SAFE[size]
    sp = Sprite(W, H)
    sp.im = _cover(photo, W, H, zoom) if photo is not None else wash(W, H, pal)
    tint = mix(pal["brand"], WHITE, 0.72)
    tint2 = mix(pal["brand"], WHITE, 0.55)
    deep = pal["deep"]
    # the brand chip, top left (the kit's green brand bar)
    chip_text = b["brand"]["company"]
    cf = font("AS", 40)
    cw = int(cf.getlength(chip_text)) + 60 + (0 if logo is None else 90)
    chip = Sprite(cw, 96)
    chip.draw().rectangle((0, 0, cw - 1, 95), fill=deep)
    x = 30
    if logo is not None:
        lg = logo.copy()
        lg.thumbnail((70, 60), Image.LANCZOS)
        chip.im.alpha_composite(lg, (x, (96 - lg.height) // 2))
        x += lg.width + 20
    chip.text((x, 48), chip_text, "AS", 40, pick_text(deep), "label", anchor="lm")
    sp.place(chip, LEFT, y0)
    # the lines: wrap each to fit, Anton, biggest that fits four bars in the frame
    size_px = {"1x1": 104, "4x5": 116, "9x16": 116, "9x16v": 104}[size]
    colours = [(tint, pick_text(tint)), (WHITE, (26, 26, 25)), (tint2, pick_text(tint2))]
    room = y1 - y0 - 130
    while True:
        rows = []
        for ln in lines:
            rows.extend(wrap(ln.replace("*", ""), "AN", size_px, W - LEFT * 2 - 60))
        rows = rows[:5]
        sprites = []
        for i, r in enumerate(rows):
            last = i == len(rows) - 1 and cta
            bg, fg = (deep, pick_text(deep)) if last else colours[i % 2]
            sprites.append(_bar(r, size_px, bg, fg))
        total = sum(s.h for s in sprites) + 10 * (len(sprites) - 1)
        extra = 0
        btn = None
        note = None
        if cta:
            btn = pill({**pal, "btn": deep, "on_btn": pick_text(deep)}, b["copy"]["photo_compare"]["cta"], 44, W - 160)
            extra += btn.h + 30
        if small:
            note = _bar(small, 36, WHITE, (26, 26, 25), "AS", 20, 12)
            extra += note.h + 24
        if total + extra <= room or size_px <= 64:
            break
        size_px -= 8
    top = y1 - total - extra if photo is not None else y0 + 160 + max(0, (y1 - y0 - 160 - total - extra) // 2)
    for s_ in sprites:
        sp.place(s_, LEFT, top)
        top += s_.h + 10
    if btn is not None:
        sp.place(btn, LEFT - 14, top + 20)
        top += btn.h + 30
    if note is not None:
        sp.place(note, LEFT, top + 4)
    return sp
