"""v2 stills: the proven devices, laid out for each size.

    photo_compare     the two-card comparison ("Rent from a tenant" white card vs "Short-term let" brand card),
                      the label under it, a benefits line with "you stay the owner", the button (1:1, 4:5, 9:16)
    photo_breakdown   one big number over the report's breakdown table, redrawn natively (1:1, 4:5, 9:16)
    carousel_1..5     five 1:1 cards written card by card: hook, comparison, breakdown, what the report shows, offer

30 Nov 2026 (three different angles: each ad tells its own angle, and the one example is told a different way per ad):
    photo_big         one big take-home number on a deep block (the 'big' telling, or the quietest month's)
    photo_ledger      the breakdown sheet on its own, every cost line down to the take-home (the 'ledger' telling)
    photo_year        the 12-month shape of the bookings on a card, with the take-home under it (the 'year' telling)
    photo_compare     also draws the 'empty' telling: "Left empty, £0" against the take-home
and the carousel's new pictures: empty, quiet, big, year. Each output may carry a `look` (palette.py), a `telling` and
a `copy` (which photo copy it uses). Text drawn straight on the page uses the page keys, so every look reads.

Content is built as a column of blocks and centred inside the size's safe zone (9:16: y 270 to 1250, the
kit's Reels-safe band; 1:1 and 4:5 keep a margin). When it does not fit, the gaps close first, then the
type steps down (never under the kit's minimums), then optional blocks drop in a fixed order. Nothing is
ever cut off: a block that cannot fit is a render failure, not a cropped ad.
"""
from kit import (Sprite, report_cover, cards_pair, breakdown_sheet, drop_shadow, header, money, paper_bg, pill, plain_block, report_sheet,
                 roads, rules_sheet, scaled, tenancy_sheet, away_card, text_block, vstack, big_block, year_card)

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
def _copy(b, out, default):
    return b["copy"][(out or {}).get("copy", default)]


def photo_compare(b, pal, logo, size, out=None):
    W, H = SIZES[size]
    cw = W - MARGIN * 2
    c = _copy(b, out, "photo_compare")
    f = dict(b["figures"])
    if (out or {}).get("telling") == "empty" and f.get("empty"):
        f["left"] = f["empty"]
    hs0 = {"1x1": 84, "4x5": 92, "9x16": 88}[size]
    card_h0 = {"1x1": 360, "4x5": 400, "9x16": 380}[size]

    def make(k):
        hs = _sz(hs0, k, 70)
        blocks = [(header(pal, b["brand"]["company"], logo), 0, None)]
        blocks.append((text_block([c["hook"]], hs, cw, pal["on_page"], pal["page_accent"], "headline"), 34, None))
        if c["sub"]:
            blocks.append((text_block(c["sub"], _sz(44, k, 42), cw - 40, pal["on_page"], pal["page_accent"], "read", style="M", gap=1.2), 10, 2))
        blocks.append((cards_pair(pal, f["left"], f["right"], cw, _sz(card_h0, k, 350)), 30, None))
        blocks.append((plain_block(b["label"], "M", 34, cw, pal["on_page2"], "label"), 4, None))
        if c.get("benefits"):
            blocks.append((benefits_line(pal, c["benefits"], cw), 22, 3))
        blocks.append((pill(pal, c["cta"], _sz(42, k, 42), cw), 26, None))
        blocks.append((plain_block(c["cta_sub"], "M", 34, cw, pal["on_page2"], "label"), 4, 1))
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
        return text_block(items, 34, maxw, pal["page_accent"], pal["page_accent"], "label", gap=1.25)
    sp = Sprite(maxw, int(size * 1.6))
    sp.text((maxw / 2, sp.h / 2), text, "S", size, pal["page_accent"], "label", anchor="mm")
    return sp


# ------------------------------------------------------------------ photo ad 2: one big number over the breakdown
def big_number(pal, big, k):
    size = _sz(150, k, 110)
    from kit import font
    num = money(big["amount"])
    w = int(max(font("B", size).getlength(num), font("S", 42).getlength(big["unit"] + ", " + big["caption"]))) + 40
    sp = Sprite(w, int(size * 1.05) + 70)
    sp.text((w / 2, int(size * 0.55)), num, "B", size, pal["page_strong"], "headline", anchor="mm")
    sp.text((w / 2, int(size * 1.05) + 26), big["unit"] + ", " + big["caption"], "S", 42, pal["on_page"], "read", anchor="mm")
    return sp


def photo_breakdown(b, pal, logo, size, out=None):
    W, H = SIZES[size]
    cw = W - MARGIN * 2
    c = _copy(b, out, "photo_breakdown")
    f = b["figures"]
    hs0 = {"1x1": 76, "4x5": 84, "9x16": 84}[size]

    def make(k):
        blocks = [(header(pal, b["brand"]["company"], logo), 0, None)]
        blocks.append((text_block([c["hook"]], _sz(hs0, k, 70), cw, pal["on_page"], pal["page_accent"], "headline"), 30, None))
        if c["sub"]:
            blocks.append((text_block(c["sub"], 42, cw - 40, pal["on_page"], pal["page_accent"], "read", style="M"), 8, 2))
        blocks.append((big_number(pal, f["big"], k), 18, None))
        rows = f["breakdown"]["rows"]
        if size == "1x1":
            # a crop of the table, as the kit's report crops: the costs and the circled total
            rows = [r for r in rows if r["kind"] != "gross"]
        sheet = breakdown_sheet(pal, f["breakdown"]["title"], rows, b["stamp"], w=cw - 40, row_px=_sz(38, k, 34))
        blocks.append((rotated(drop_shadow(sheet, 16, 8, 45), -1.0), 4, None))
        blocks.append((plain_block(b["label"], "M", 34, cw, pal["on_page2"], "label"), 0, None))
        blocks.append((pill(pal, c["cta"], 42, cw), 22, 2))
        blocks.append((plain_block(c["cta_sub"], "M", 34, cw, pal["on_page2"], "label"), 4, 1))
        return blocks

    return _fit(W, H, size, make, pal)


# ------------------------------------------------------------------ 30 Nov 2026: one big number, the ledger, the year
def _tail(blocks, b, pal, c, cw, k, label=True):
    if label:
        blocks.append((plain_block(b["label"], "M", 34, cw, pal["on_page2"], "label"), 4, None))
    if c.get("benefits"):
        blocks.append((benefits_line(pal, c["benefits"], cw), 18, 3))
    blocks.append((pill(pal, c["cta"], _sz(42, k, 42), cw), 24, None))
    blocks.append((plain_block(c["cta_sub"], "M", 34, cw, pal["on_page2"], "label"), 4, 1))
    return blocks


def photo_big(b, pal, logo, size, out=None):
    """One big take-home number on a deep block: the 'big' telling, or the quietest month's take-home."""
    W, H = SIZES[size]
    cw = W - MARGIN * 2
    c = _copy(b, out, "photo_compare")
    f = b["figures"]
    big = f["quiet"] if (out or {}).get("telling") == "quietest" and f.get("quiet") else f["big"]
    hs0 = {"1x1": 84, "4x5": 92, "9x16": 88}[size]

    def make(k):
        blocks = [(header(pal, b["brand"]["company"], logo), 0, None)]
        blocks.append((text_block([c["hook"]], _sz(hs0, k, 70), cw, pal["on_page"], pal["page_accent"], "headline"), 34, None))
        if c["sub"]:
            blocks.append((text_block(c["sub"], _sz(44, k, 42), cw - 40, pal["on_page"], pal["page_accent"], "read", style="M", gap=1.2), 10, 2))
        blocks.append((big_block(pal, big, w=cw - 60, k=k), 28, None))
        return _tail(blocks, b, pal, c, cw, k)

    return _fit(W, H, size, make, pal)


def photo_ledger(b, pal, logo, size, out=None):
    """The breakdown sheet on its own, large: every cost line down to the circled take-home (a record card)."""
    W, H = SIZES[size]
    cw = W - MARGIN * 2
    c = _copy(b, out, "photo_compare")
    f = b["figures"]
    hs0 = {"1x1": 80, "4x5": 88, "9x16": 88}[size]

    def make(k):
        blocks = [(header(pal, b["brand"]["company"], logo), 0, None)]
        blocks.append((text_block([c["hook"]], _sz(hs0, k, 70), cw, pal["on_page"], pal["page_accent"], "headline"), 30, None))
        if c["sub"]:
            blocks.append((text_block(c["sub"], _sz(42, k, 42), cw - 40, pal["on_page"], pal["page_accent"], "read", style="M"), 8, 2))
        sheet = breakdown_sheet(pal, f["breakdown"]["title"], f["breakdown"]["rows"], b["stamp"], w=cw - 20, row_px=_sz(42, k, 36))
        blocks.append((drop_shadow(sheet, 16, 8, 45), 22, None))
        return _tail(blocks, b, pal, c, cw, k)

    return _fit(W, H, size, make, pal)


def year_line(pal, big, maxw):
    """'£2,350 a month, take-home after every fee' in one line under the year card."""
    return text_block(["*%s* %s, %s" % (money(big["amount"]), big["unit"], big["caption"])], 42, maxw, pal["on_page"], pal["page_accent"], "read", style="S")


def photo_year(b, pal, logo, size, out=None):
    """The example's 12 months as bars on a card (no numbers on them), and the take-home in one line under it."""
    W, H = SIZES[size]
    cw = W - MARGIN * 2
    c = _copy(b, out, "photo_compare")
    f = b["figures"]
    quiet = (out or {}).get("telling") == "quietest" and f.get("quiet")
    big = f["quiet"] if quiet else f["big"]
    hs0 = {"1x1": 80, "4x5": 88, "9x16": 88}[size]

    def make(k):
        blocks = [(header(pal, b["brand"]["company"], logo), 0, None)]
        blocks.append((text_block([c["hook"]], _sz(hs0, k, 70), cw, pal["on_page"], pal["page_accent"], "headline"), 30, None))
        if c["sub"]:
            blocks.append((text_block(c["sub"], _sz(42, k, 42), cw - 40, pal["on_page"], pal["page_accent"], "read", style="M"), 8, 2))
        card = year_card(pal, f["bars"], stamp=b["stamp"], mark_low=bool(quiet), w=cw - 40, h={"1x1": 360, "4x5": 440, "9x16": 320}[size])
        blocks.append((drop_shadow(card, 16, 8, 45), 24, None))
        blocks.append((year_line(pal, big, cw), 18, None))
        return _tail(blocks, b, pal, c, cw, k)

    return _fit(W, H, size, make, pal)


# ------------------------------------------------------------------ 1 Dec 2026: the kit's own frames (kitdesigns.py)
import kitdesigns as K  # noqa: E402

KIT_LAYOUTS = ("kit_big0", "kit_big", "kit_bigq", "kit_ledger", "kit_race", "kit_bars")


def _hook_lines(text, size=60, maxw=940):
    from kit import wrap
    return wrap(text.replace("*", ""), "S", size, maxw)[:3]


def _caption(big):
    return _hook_lines(big["unit"] + ", " + big["caption"], 56, 900)[:2]


def kit_layout(b, pal, logo, layout, size, out=None, photo=None):
    f = b["figures"]
    c = _copy(b, out, "photo_compare")
    telling = (out or {}).get("telling")
    if layout == "kit_big0":
        return K.big(b, pal, logo, size, 0, _hook_lines(c["hook"]), cta=True)
    if layout == "kit_bigq" and f.get("quiet"):
        return K.big(b, pal, logo, size, f["quiet"]["amount"], _caption(f["quiet"]))
    if layout in ("kit_big", "kit_bigq"):
        return K.big(b, pal, logo, size, f["big"]["amount"], _caption(f["big"]))
    if layout == "kit_ledger":
        return K.ledger(b, pal, logo, size)
    if layout == "kit_race":
        return K.race(b, pal, logo, size, empty=telling == "empty")
    return K.bars(b, pal, logo, size, [c["hook"]], photo=photo)


# The carousel's cards drawn as whole kit frames (no words above them: the frame carries its own).
KIT_OBJECTS = ("hookbars", "ctabars", "race", "ledger", "bignum", "big0", "bigq")


def kit_card(b, pal, logo, kind, card, photo=None, telling=None):
    f = b["figures"]
    if kind == "hookbars":
        return K.bars(b, pal, logo, "1x1", card["lines"][:1], photo=photo)
    if kind == "ctabars":
        return K.bars(b, pal, logo, "1x1", card["lines"][:1], cta=True, small=b["copy"]["photo_compare"]["cta_sub"])
    if kind == "race":
        return K.race(b, pal, logo, "1x1", empty=telling == "empty", cta=False)
    if kind == "ledger":
        return K.ledger(b, pal, logo, "1x1", cta=False)
    if kind == "big0":
        return K.big(b, pal, logo, "1x1", 0, _hook_lines(card["lines"][0], 56, 900)[:2], cta=False)
    if kind == "bigq" and f.get("quiet"):
        return K.big(b, pal, logo, "1x1", f["quiet"]["amount"], _caption(f["quiet"]), cta=False)
    return K.big(b, pal, logo, "1x1", f["big"]["amount"], _caption(f["big"]), cta=False)


def rotated(sp, deg):
    out = Sprite(sp.w + 40, sp.h + 30)
    out.place(sp, 20, 15, rot=deg)
    return out


# ------------------------------------------------------------------ the carousel (1:1, written card by card)
def carousel(b, pal, logo, n, out=None, photo=None):
    W = H = 1080
    card = b["copy"]["carousel"][n - 1]
    if card["object"] in KIT_OBJECTS:
        return kit_card(b, pal, logo, card["object"], card, photo=photo, telling=(out or {}).get("telling"))
    f = b["figures"]
    frame = Sprite(W, H)
    frame.im = paper_bg(W, H, pal, seed=5 + n)
    hd = header(pal, b["brand"]["company"], logo)
    frame.place(hd, (W - hd.w) // 2, 40)
    top = 40 + hd.h + 34
    lines = card["lines"]
    if n == 1:
        t1 = text_block(lines[:1], 76, W - 120, pal["on_page"], pal["page_accent"], "headline")
        parts = [(t1, 0)]
        if len(lines) > 1:
            parts.append((text_block(lines[1:], 44, W - 160, pal["on_page"], pal["page_accent"], "read", style="M"), 6))
        txt = vstack(parts, 0)
    else:
        txt = text_block(lines, 48, W - 140, pal["on_page"], pal["page_accent"], "read", gap=1.22)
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
    label = plain_block(b["label"], "M", 34, 960, pal["on_page2"], "label")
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
    if kind == "empty":
        return cards_pair(pal, f.get("empty") or f["left"], f["right"], 900, 400), label
    if kind == "quiet" and f.get("quiet"):
        return big_block(pal, f["quiet"], w=820), label
    if kind in ("big", "quiet"):
        return big_block(pal, f["big"], w=820), label
    if kind == "year" and f.get("bars"):
        # Short enough to fit a carousel card without scaling, so its month letters stay at the 32px minimum.
        return drop_shadow(year_card(pal, f["bars"], stamp=b["stamp"], w=880, h=380), 18, 10, 50), label
    if kind == "year":
        return big_block(pal, f["big"], w=820), label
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
    free = plain_block(c["cta_sub"], "M", 36, 440, pal["on_page2"], "label")
    right = vstack([(btn, 0), (free, 18)], 0)
    out = Sprite(cover.w + 40 + right.w, max(cover.h, right.h) + 30)
    out.place(cover, 0, 0, rot=-3)
    out.place(right, cover.w + 40, (out.h - right.h) // 2)
    return out, None


PHOTO = {"photo_compare": photo_compare, "photo_breakdown": photo_breakdown, "photo_big": photo_big, "photo_ledger": photo_ledger, "photo_year": photo_year}


def render(b, pal, logo, layout, size, out=None, photo=None):
    if layout in KIT_LAYOUTS:
        return kit_layout(b, pal, logo, layout, size, out, photo)
    if layout in PHOTO:
        return PHOTO[layout](b, pal, logo, size, out)
    return carousel(b, pal, logo, int(layout.split("_")[1]), out, photo)
