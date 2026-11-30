"""v2 stills: the palette, derived from ONE brand colour.

Follows the approved "paper" look of the ad kit (warm white page, near-black type, one brand colour for the
dark card, the button, the top rule and the serif-italic accent), with every colour worked out from the
customer's own colour instead of a fixed green:

    paper    warm white page                   ink / ink2   near-black and grey type
    brand    the customer's colour (the top rule and the chips)
    deep     the brand colour, darkened only as far as white type needs 4.5:1 on it (dark card, button)
    accent   the brand colour, darkened only as far as it needs 3:1 on the paper (the italic accent word)
    light    a pale tint that reads at 4.5:1 on deep (the big number on the dark card)
    tint     a very pale tint (highlighted report rows)

Text on a colour is white or near-black, whichever has the higher WCAG contrast: the same rule as
src/lib/ad-packs/checks.ts pickTextColour (TEXT_ON_DARK #ffffff, TEXT_ON_LIGHT #111111).

LOOKS (30 Nov 2026, three different angles; the ad kit's engine themes dark, sage and paper, each built on the customer's
colour instead of a fixed green). The cards and sheets keep their own white faces and the keys above; only what is drawn
straight on the PAGE changes, through the page keys:

    page         the background                     paper: warm white   sage: a pale tint of the brand   dark: the brand, near black
    on_page      headlines and read lines on it     near-black on paper and sage, white on dark
    on_page2     labels on it (4.5:1)
    page_accent  the serif-italic accent word (3:1)
    page_strong  a big number straight on the page
    btn, on_btn  the button and its type

"paper" gives exactly the keys a brief without a look always had, so an older brief draws as before.
"""
import colorsys
import re

HEX6 = re.compile(r"^#[0-9a-fA-F]{6}$")
WHITE = (255, 255, 255)
BLACK = (0, 0, 0)
TEXT_ON_DARK = (255, 255, 255)
TEXT_ON_LIGHT = (17, 17, 17)

PAPER = (251, 249, 244)
INK = (24, 30, 26)
INK2 = (88, 94, 88)
RULE = (226, 222, 212)


def parse_hex(value):
    if not isinstance(value, str) or not HEX6.match(value.strip()):
        return None
    h = value.strip()[1:]
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def mix(rgb, target, amount):
    return tuple(int(round(c + (t - c) * amount)) for c, t in zip(rgb, target))


def _channel(v):
    s = v / 255.0
    return s / 12.92 if s <= 0.03928 else ((s + 0.055) / 1.055) ** 2.4


def luminance(rgb):
    r, g, b = rgb[:3]
    return 0.2126 * _channel(r) + 0.7152 * _channel(g) + 0.0722 * _channel(b)


def contrast(a, b):
    la, lb = luminance(a), luminance(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


def pick_text(rgb):
    """White or near-black, whichever reads better on rgb (checks.ts pickTextColour)."""
    return TEXT_ON_DARK if contrast(rgb, TEXT_ON_DARK) >= contrast(rgb, TEXT_ON_LIGHT) else TEXT_ON_LIGHT


def _towards(rgb, target, against, need, step=0.06):
    """Move rgb towards target in small steps until it has `need` contrast against `against`."""
    out = tuple(rgb)
    k = 0.0
    while contrast(out, against) < need and k < 1.0:
        k = min(1.0, k + step)
        out = mix(rgb, target, k)
    return out


def _bright(rgb):
    """A light, still-coloured tint of the brand (the kit's bright number on the dark card), not a grey."""
    h, l, s = colorsys.rgb_to_hls(*(c / 255 for c in rgb))
    r, g, b = colorsys.hls_to_rgb(h, 0.8, max(s, 0.55) if s > 0.05 else s)
    return (int(r * 255), int(g * 255), int(b * 255))


LOOKS = ("paper", "sage", "dark")


def palette(hex_colour, look="paper"):
    brand = parse_hex(hex_colour)
    if brand is None or look not in LOOKS:
        raise ValueError("colour")
    deep = _towards(brand, BLACK, WHITE, 4.5)
    accent = _towards(brand, BLACK, PAPER, 3.0)
    light = _towards(_bright(brand), WHITE, deep, 4.5)
    on_deep2 = _towards(mix(WHITE, brand, 0.22), WHITE, deep, 4.5)
    tint = mix(brand, WHITE, 0.84)
    tint2 = mix(brand, WHITE, 0.93)
    if look == "sage":
        page = mix(brand, WHITE, 0.8)
        on_page, on_page2 = INK, _towards((70, 76, 70), BLACK, page, 4.5)
        page_accent = _towards(brand, BLACK, page, 3.0)
        page_strong = _towards(deep, BLACK, page, 4.5)
        btn = page_strong
    elif look == "dark":
        page = mix(deep, BLACK, 0.55)
        on_page, on_page2 = WHITE, _towards((214, 220, 214), WHITE, page, 4.5)
        page_accent = _towards(light, WHITE, page, 3.0)
        page_strong = _towards(light, WHITE, page, 4.5)
        btn = page_strong
    else:
        page, on_page, on_page2, page_accent, page_strong, btn = PAPER, INK, INK2, accent, deep, deep
    return {
        "page": page,
        "on_page": on_page,
        "on_page2": on_page2,
        "page_accent": page_accent,
        "page_strong": page_strong,
        "btn": btn,
        "on_btn": pick_text(btn) if look != "paper" else WHITE,
        "paper": PAPER,
        "ink": INK,
        "ink2": INK2,
        "rule": RULE,
        "brand": brand,
        "deep": deep,
        "accent": accent,
        "light": light,
        "on_deep": WHITE,
        "on_deep2": on_deep2,
        "tint": tint,
        "tint2": tint2,
        "white": WHITE,
    }
