"""v2 stills: the three proven devices, laid out for each size.

    photo_compare     the two-card comparison ("Rent from a tenant" white card vs "Short-term let" brand card),
                      the label under it, a benefits line with "you stay the owner", the button (1:1, 4:5, 9:16)
    photo_breakdown   one big number over the report's breakdown table, redrawn natively (1:1, 4:5, 9:16)
    carousel_1..5     five 1:1 cards written card by card: hook, comparison, breakdown, what the report shows, offer

Content is built as a column of blocks and centred inside the size's safe zone (9:16: y 270 to 1250, the
kit's Reels-safe band; 1:1 and 4:5 keep a margin). When it does not fit, the gaps close first, then the
type steps down (never under the kit's minimums), then optional blocks drop in a fixed order. Nothing is
ever cut off: a block that cannot fit is a render failure, not a cropped ad.
"""
from kit import (Sprite, report_cover, cards_pair, breakdown_sheet, drop_shadow, header, money, paper_bg, pill, plain_block, report_sheet,
                 roads, rules_sheet, scaled, tenancy_sheet, away_card, text_block, vstack)

SAFE = {"1x1": (44, 1046), "4x5": (56, 1300), "9x16": (270, 1250)}
SIZES = {"1x1": (1080, 1080), "4x5": (1080, 1350), "9x16": (1080, 1920)}
MARGIN = 60


class TooTall(Exception):
    pass


def _fit(W, H, size, make, pal):
    """make(k) -> [(sprite, gap_before, drop_rank or None)]. Returns the full frame."""
    y0, y1 = SAFE[size]
    avail = y1 - y0
    for k in (1.0, 0.93, 0.86, 0.8):
        blocks = make(k)
        for drop in range(0, 4):
            keep = [b for b in blocks if b[2] is None or b[2] > drop]
            for gk in (1.0, 0.8, 0.6, 0.45):
                total = sum(s.h for s, _, _ in keep) + sum(int(g * gk) for _, g, _ in keep[1:])
                if total <= avail:
                    frame = Sprite(W, H)
                    frame.im = paper_bg(W, H, pal)
                    col = vstack([(s, int(g * gk)) for s, g, _ in keep], 0)
                    frame.place(col, (W - col.w) // 2, y0 + (avail - total) // 2)
                    return frame
    raise TooTall(size)


def _sz(base, k, floor):
    return max(floor, int(base * k))


# ------------------------------------------------------------------ photo ad 1: the comparison
def photo_compare(b, pal, logo, size):
    W, H = SIZES[size]
    cw = W - MARGIN * 2
    c = b["copy"]["photo_compare"]
    f = b["figures"]
    hs0 = {"1x1": 84, "4x5": 92, "9x16": 88}[size]
    card_h0 = {"1x1": 360, "4x5": 400, "9x16": 380}[size]

    def make(k):
        hs = _sz(hs0, k, 70)
        blocks = [(header(pal, b["brand"]["company"], logo), 0, None)]
        blocks.append((text_block([c["hook"]], hs, cw, pal["ink"], pal["accent"], "headline"), 34, None))
        if c["sub"]:
            blocks.append((text_block(c["sub"], _sz(44, k, 42), cw - 40, pal["ink"], pal["accent"], "read", style="M", gap=1.2), 10, 2))
        blocks.append((cards_pair(pal, f["left"], f["right"], cw, _sz(card_h0, k, 350)), 30, None))
        blocks.append((plain_block(b["label"], "M", 34, cw, pal["ink2"], "label"), 4, None))
        if c["benefits"]:
            blocks.append((benefits_line(pal, c["benefits"], cw), 22, None))
        blocks.append((pill(pal, c["cta"], _sz(42, k, 42), cw), 26, None))
        blocks.append((plain_block(c["cta_sub"], "M", 34, cw, pal["ink2"], "label"), 4, 1))
        return blocks

    return _fit(W, H, size, make, pal)


def benefits_line(pal, items, maxw):
    """'No tenancy to get stuck in · You stay the owner' in the accent colour, one line, 34px or more."""
    text = "  ·  ".join(items)
    size = 38
    from kit import font
    while font("S", size).getlength(text) > maxw and size > 34:
        size -= 1
    if font("S", size).getlength(text) > maxw:
        return text_block(items, 34, maxw, pal["accent"], pal["accent"], "label", gap=1.25)
    sp = Sprite(maxw, int(size * 1.6))
    sp.text((maxw / 2, sp.h / 2), text, "S", size, pal["accent"], "label", anchor="mm")
    return sp


# ------------------------------------------------------------------ photo ad 2: one big number over the breakdown
def big_number(pal, big, k):
    size = _sz(150, k, 110)
    from kit import font
    num = money(big["amount"])
    w = int(max(font("B", size).getlength(num), font("S", 42).getlength(big["unit"] + ", " + big["caption"]))) + 40
    sp = Sprite(w, int(size * 1.05) + 70)
    sp.text((w / 2, int(size * 0.55)), num, "B", size, pal["deep"], "headline", anchor="mm")
    sp.text((w / 2, int(size * 1.05) + 26), big["unit"] + ", " + big["caption"], "S", 42, pal["ink"], "read", anchor="mm")
    return sp


def photo_breakdown(b, pal, logo, size):
    W, H = SIZES[size]
    cw = W - MARGIN * 2
    c = b["copy"]["photo_breakdown"]
    f = b["figures"]
    hs0 = {"1x1": 76, "4x5": 84, "9x16": 84}[size]

    def make(k):
        blocks = [(header(pal, b["brand"]["company"], logo), 0, None)]
        blocks.append((text_block([c["hook"]], _sz(hs0, k, 70), cw, pal["ink"], pal["accent"], "headline"), 30, None))
        if c["sub"]:
            blocks.append((text_block(c["sub"], 42, cw - 40, pal["ink"], pal["accent"], "read", style="M"), 8, 2))
        blocks.append((big_number(pal, f["big"], k), 18, None))
        rows = f["breakdown"]["rows"]
        if size == "1x1":
            # a crop of the table, as the kit's report crops: the costs and the circled total
            rows = [r for r in rows if r["kind"] != "gross"]
        sheet = breakdown_sheet(pal, f["breakdown"]["title"], rows, b["stamp"], w=cw - 40, row_px=_sz(38, k, 34))
        blocks.append((rotated(drop_shadow(sheet, 16, 8, 45), -1.0), 4, None))
        blocks.append((plain_block(b["label"], "M", 34, cw, pal["ink2"], "label"), 0, None))
        blocks.append((pill(pal, c["cta"], 42, cw), 22, 2))
        blocks.append((plain_block(c["cta_sub"], "M", 34, cw, pal["ink2"], "label"), 4, 1))
        return blocks

    return _fit(W, H, size, make, pal)


def rotated(sp, deg):
    out = Sprite(sp.w + 40, sp.h + 30)
    out.place(sp, 20, 15, rot=deg)
    return out


# ------------------------------------------------------------------ the carousel (1:1, written card by card)
def carousel(b, pal, logo, n):
    W = H = 1080
    card = b["copy"]["carousel"][n - 1]
    f = b["figures"]
    frame = Sprite(W, H)
    frame.im = paper_bg(W, H, pal, seed=5 + n)
    hd = header(pal, b["brand"]["company"], logo)
    frame.place(hd, (W - hd.w) // 2, 40)
    top = 40 + hd.h + 34
    lines = card["lines"]
    if n == 1:
        t1 = text_block(lines[:1], 76, W - 120, pal["ink"], pal["accent"], "headline")
        parts = [(t1, 0)]
        if len(lines) > 1:
            parts.append((text_block(lines[1:], 44, W - 160, pal["ink"], pal["accent"], "read", style="M"), 6))
        txt = vstack(parts, 0)
    else:
        txt = text_block(lines, 48, W - 140, pal["ink"], pal["accent"], "read", gap=1.22)
    frame.place(txt, (W - txt.w) // 2, top)
    area_top, area_bottom = top + txt.h + 26, 1046
    obj, under = _object(b, pal, card["object"], f)
    if under is not None:
        area_bottom -= under.h + 6
    room_h, room_w = area_bottom - area_top, W - 80
    k = min(1.0, room_h / obj.h, room_w / obj.w)
    if k < 0.8:
        raise TooTall("carousel_%d" % n)
    obj = scaled(obj, k)
    frame.place(obj, (W - obj.w) // 2, area_top + (room_h - obj.h) // 2)
    if under is not None:
        frame.place(under, (W - under.w) // 2, area_bottom + 6)
    return frame


def _object(b, pal, kind, f):
    """The picture of a carousel card, and the line under it (the example label on figure cards)."""
    label = plain_block(b["label"], "M", 34, 960, pal["ink2"], "label")
    if kind in ("tenancy", "rules"):
        sheet = tenancy_sheet(pal) if kind == "tenancy" else rules_sheet(pal)
        left = f["left"]["title"] if f["left"] else "Bookings"
        rd = roads(pal, left, f["right"]["title"])
        sh = drop_shadow(sheet)
        out = Sprite(sh.w + rd.w + 50, max(sh.h, rd.h) + 30)
        out.place(sh, 0, 0, rot=-3)
        out.place(rd, sh.w + 50, (out.h - rd.h) // 2)
        return out, None
    if kind == "away":
        return drop_shadow(away_card(pal), 18, 10, 50), None
    if kind == "compare":
        return cards_pair(pal, f["left"], f["right"], 900, 400), label
    if kind == "breakdown":
        sheet = breakdown_sheet(pal, f["breakdown"]["title"], f["breakdown"]["rows"], b["stamp"], w=900, row_px=36)
        return rotated(drop_shadow(sheet, 16, 8, 45), -1.0), label
    if kind == "report":
        return drop_shadow(report_sheet(pal, b["stamp"], b["copy"]["report_items"], f["bars"]), 18, 10, 50), None
    # offer: the button, the free line and "you stay the owner"
    c = b["copy"]["photo_compare"]
    cover = drop_shadow(report_cover(pal, b["brand"]["company"], b["stamp"]), 18, 10, 50)
    btn = pill(pal, c["cta"], 44, 470)
    free = plain_block(c["cta_sub"], "M", 36, 440, pal["ink2"], "label")
    right = vstack([(btn, 0), (free, 18)], 0)
    out = Sprite(cover.w + 40 + right.w, max(cover.h, right.h) + 30)
    out.place(cover, 0, 0, rot=-3)
    out.place(right, cover.w + 40, (out.h - right.h) // 2)
    return out, None


def render(b, pal, logo, layout, size):
    if layout == "photo_compare":
        return photo_compare(b, pal, logo, size)
    if layout == "photo_breakdown":
        return photo_breakdown(b, pal, logo, size)
    return carousel(b, pal, logo, int(layout.split("_")[1]))
