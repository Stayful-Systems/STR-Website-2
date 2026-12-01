"""v2 stills: brief.json (version 3), the contract between the TypeScript side and this renderer.

A closed field set: an unknown key anywhere, a missing key or a value of the wrong shape refuses the WHOLE
brief (stills.py prints `ERR bad_brief` and exits 2). Paths are relative to the folder the brief sits in and
may not leave it. The TypeScript side writes it with src/lib/ad-packs/stills-brief.ts (a test pins the match).

    {
      "version": 3,
      "brand":   {"company": str 1-80, "colour": "#RRGGBB", "logo": "<relative path>" | null},
      "label":   str (the example label, drawn under every figure),
      "stamp":   str ("Example report", on the drawn report pieces),
      "figures": {
        "left":  null | {"title", "amount" (int > 0), "unit", "sub"},     the white card (rent from a tenant)
        "right": {"title", "amount", "unit", "sub"},                      the brand card (short-term let)
        "big":   {"amount", "unit", "caption"},                           photo ad 2's big number
        "breakdown": {"title", "rows": [{"label", "amount" (int >= 0), "kind": "gross"|"cost"|"total"}] 2-6,
                      the last row the only "total"},
        "bars":  null | [12 numbers 0..1]                                 the 12-month shape, no numbers shown
        optional since 30 Nov 2026:
        "quiet": {"amount", "unit", "caption"}                            the quietest month's take-home
        "empty": {"title", "amount": 0, "unit", "sub"}                    the 'empty' telling's white card
      },
      "copy": {
        "photo_compare":   {"hook": str, "sub": [str], "benefits": [str], "cta": str, "cta_sub": str},
        "photo_breakdown": {"hook": str, "sub": [str], "cta": str, "cta_sub": str},
        "carousel": [ {"lines": [str 1-3], "object": OBJECT} x 5 ],
        "report_items": [str 2-4]
      },
      "outputs": [ {"layout": LAYOUT, "size": "1x1"|"4x5"|"9x16", "file": "<name>.png",
                    optional since 30 Nov 2026: "look": LOOK, "telling": TELLING, "copy": "photo_compare"|"photo_breakdown"} ],
      "out_dir": "<relative folder>"
    }

Copy lines may mark ONE accent phrase with asterisks ("Tenant just *moved out*?"): drawn in Instrument Serif italic.
"""
import re

LAYOUTS = ("photo_compare", "photo_breakdown", "photo_big", "photo_ledger", "photo_year",
           "kit_big0", "kit_big", "kit_bigq", "kit_ledger", "kit_race", "kit_bars",
           "carousel_1", "carousel_2", "carousel_3", "carousel_4", "carousel_5")
SIZES = {"1x1": (1080, 1080), "4x5": (1080, 1350), "9x16": (1080, 1920)}
OBJECTS = ("tenancy", "rules", "away", "compare", "breakdown", "report", "offer", "empty", "quiet", "big", "year",
           "hookbars", "ctabars", "race", "ledger", "bignum", "big0", "bigq")
LOOKS = ("paper", "sage", "dark")
TELLINGS = ("compare", "empty", "ledger", "quietest", "year", "big")
COPIES = ("photo_compare", "photo_breakdown")
FILE_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,60}\.png$")
HEX6 = re.compile(r"^#[0-9A-Fa-f]{6}$")
MAX_LINE = 160


class BadBrief(Exception):
    pass


def safe_relative(p):
    if not isinstance(p, str) or p == "" or len(p) > 400:
        return False
    if p.startswith("/") or "\\" in p or ":" in p or "\0" in p:
        return False
    return not any(seg in ("..", "", ".") for seg in p.split("/"))


def _keys(obj, need, where, optional=()):
    if not isinstance(obj, dict):
        raise BadBrief(where)
    extra = set(obj) - set(need) - set(optional)
    missing = set(need) - set(obj)
    if extra or missing:
        raise BadBrief(where)


def _str(v, where, lo=1, hi=MAX_LINE):
    if not isinstance(v, str) or not (lo <= len(v.strip()) <= hi):
        raise BadBrief(where)
    if v.count("*") not in (0, 2):
        raise BadBrief(where)
    return v


def _strs(v, where, lo, hi):
    if not isinstance(v, list) or not (lo <= len(v) <= hi):
        raise BadBrief(where)
    for s in v:
        _str(s, where)
    return v


def _amount(v, where, positive=True):
    if isinstance(v, bool) or not isinstance(v, int) or v < (1 if positive else 0) or v > 10_000_000:
        raise BadBrief(where)
    return v


def _card(c, where, zero=False):
    _keys(c, ("title", "amount", "unit", "sub"), where)
    _str(c["title"], where, hi=40)
    if zero:
        if isinstance(c["amount"], bool) or c["amount"] != 0:
            raise BadBrief(where)
    else:
        _amount(c["amount"], where)
    _str(c["unit"], where, hi=30)
    _str(c["sub"], where, hi=60)


def validate(b):
    """Raise BadBrief(where) unless b is a whole, well-formed version 3 brief."""
    _keys(b, ("version", "brand", "label", "stamp", "figures", "copy", "outputs", "out_dir"), "brief")
    if b["version"] != 3:
        raise BadBrief("version")
    _keys(b["brand"], ("company", "colour", "logo"), "brand", optional=("photo",))
    if b["brand"].get("photo") is not None and not safe_relative(b["brand"]["photo"]):
        raise BadBrief("photo")
    _str(b["brand"]["company"], "company", hi=80)
    if "*" in b["brand"]["company"]:
        raise BadBrief("company")
    if not isinstance(b["brand"]["colour"], str) or not HEX6.match(b["brand"]["colour"]):
        raise BadBrief("colour")
    if b["brand"]["logo"] is not None and not safe_relative(b["brand"]["logo"]):
        raise BadBrief("logo")
    _str(b["label"], "label", hi=120)
    _str(b["stamp"], "stamp", hi=30)

    f = b["figures"]
    _keys(f, ("left", "right", "big", "breakdown", "bars"), "figures", optional=("quiet", "empty"))
    if "quiet" in f:
        _keys(f["quiet"], ("amount", "unit", "caption"), "quiet")
        _amount(f["quiet"]["amount"], "quiet")
        _str(f["quiet"]["unit"], "quiet", hi=30)
        _str(f["quiet"]["caption"], "quiet", hi=60)
    if "empty" in f:
        _card(f["empty"], "empty", zero=True)
    if f["left"] is not None:
        _card(f["left"], "left")
    _card(f["right"], "right")
    _keys(f["big"], ("amount", "unit", "caption"), "big")
    _amount(f["big"]["amount"], "big")
    _str(f["big"]["unit"], "big", hi=30)
    _str(f["big"]["caption"], "big", hi=60)
    bd = f["breakdown"]
    _keys(bd, ("title", "rows"), "breakdown")
    _str(bd["title"], "breakdown", hi=40)
    rows = bd["rows"]
    if not isinstance(rows, list) or not (2 <= len(rows) <= 6):
        raise BadBrief("rows")
    for i, r in enumerate(rows):
        _keys(r, ("label", "amount", "kind"), "rows")
        _str(r["label"], "rows", hi=36)
        _amount(r["amount"], "rows", positive=False)
        if r["kind"] not in ("gross", "cost", "total"):
            raise BadBrief("rows")
        if (r["kind"] == "total") != (i == len(rows) - 1):
            raise BadBrief("rows")
    if f["bars"] is not None:
        if not isinstance(f["bars"], list) or len(f["bars"]) != 12:
            raise BadBrief("bars")
        for v in f["bars"]:
            if isinstance(v, bool) or not isinstance(v, (int, float)) or not (0 <= v <= 1):
                raise BadBrief("bars")

    c = b["copy"]
    _keys(c, ("photo_compare", "photo_breakdown", "carousel", "report_items"), "copy")
    pc = c["photo_compare"]
    _keys(pc, ("hook", "sub", "benefits", "cta", "cta_sub"), "photo_compare")
    _str(pc["hook"], "hook", hi=60)
    _strs(pc["sub"], "sub", 0, 3)
    _strs(pc["benefits"], "benefits", 0, 3)
    _str(pc["cta"], "cta", hi=40)
    _str(pc["cta_sub"], "cta_sub", hi=80)
    pb = c["photo_breakdown"]
    _keys(pb, ("hook", "sub", "cta", "cta_sub"), "photo_breakdown")
    _str(pb["hook"], "hook", hi=60)
    _strs(pb["sub"], "sub", 0, 2)
    _str(pb["cta"], "cta", hi=40)
    _str(pb["cta_sub"], "cta_sub", hi=80)
    car = c["carousel"]
    if not isinstance(car, list) or len(car) != 5:
        raise BadBrief("carousel")
    for card in car:
        _keys(card, ("lines", "object"), "carousel")
        _strs(card["lines"], "carousel", 1, 3)
        if card["object"] not in OBJECTS:
            raise BadBrief("carousel")
    _strs(c["report_items"], "report_items", 2, 4)

    outs = b["outputs"]
    if not isinstance(outs, list) or not (1 <= len(outs) <= 16):
        raise BadBrief("outputs")
    seen = set()
    for o in outs:
        _keys(o, ("layout", "size", "file"), "outputs", optional=("look", "telling", "copy"))
        if o["layout"] not in LAYOUTS or o["size"] not in SIZES:
            raise BadBrief("outputs")
        if o.get("look", "paper") not in LOOKS or o.get("telling", "compare") not in TELLINGS or o.get("copy", "photo_compare") not in COPIES:
            raise BadBrief("outputs")
        if (o.get("telling") == "quietest" and "quiet" not in f) or (o.get("telling") == "empty" and "empty" not in f):
            raise BadBrief("outputs")
        if o["layout"] == "kit_big0" and "empty" not in f:
            raise BadBrief("outputs")
        if o["layout"] == "photo_year" and f["bars"] is None:
            raise BadBrief("outputs")
        if o["layout"].startswith("carousel") and o["size"] != "1x1":
            raise BadBrief("outputs")
        if not isinstance(o["file"], str) or not FILE_RE.match(o["file"]) or o["file"] in seen:
            raise BadBrief("outputs")
        seen.add(o["file"])
    if not safe_relative(b["out_dir"]):
        raise BadBrief("out_dir")
    return b
