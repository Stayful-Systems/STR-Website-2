"""v2 stills (ad-render/v2): brief validation, sizes, brand, label, type sizes, safe zone, no source brand.

Run: PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s ad-render/tests
"""
import json
import os
import subprocess
import sys
import tempfile
import unittest

V2 = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "v2")
sys.path.insert(0, V2)

from PIL import Image, ImageDraw  # noqa: E402

import brief as B  # noqa: E402
import stills  # noqa: E402
from palette import contrast, palette  # noqa: E402

COMPANY = "Harbour & Pine"
LABEL = "Example: a 2-bed. Every property is different."
SOURCE = "stay" + "ful"
# Another business's example figures, built from sums so this file never spells them out (render-assets.test.ts).
SOURCE_FIGURES = tuple("{:,}".format(n) for n in (2000 + 399, 1000 + 349, 3000 + 97, 7000 + 681, 900 + 39, 3000 + 743, 4000 + 371, 2000 + 322, 1000 + 10))
MIN = {"headline": 70, "read": 42, "label": 34, "small": 32}


def sample(logo=None, left=True, colour="#1f4e79"):
    outs = [{"layout": "photo_compare", "size": s, "file": "17-card1-%s.png" % s} for s in ("1x1", "4x5", "9x16")]
    outs += [{"layout": "photo_breakdown", "size": s, "file": "17-card2-%s.png" % s} for s in ("1x1", "4x5", "9x16")]
    outs += [{"layout": "carousel_%d" % i, "size": "1x1", "file": "3a-card%d-1x1.png" % i} for i in range(1, 6)]
    return {
        "version": 3,
        "brand": {"company": COMPANY, "colour": colour, "logo": logo},
        "label": LABEL,
        "stamp": "Example report",
        "figures": {
            "left": {"title": "Rent from a tenant", "amount": 1035, "unit": "a month", "sub": "after the letting agent's fee"} if left else None,
            "right": {"title": "Short-term let", "amount": 2139, "unit": "a month", "sub": "take-home, after every fee"},
            "big": {"amount": 2139, "unit": "a month", "caption": "take-home after every fee"},
            "breakdown": {"title": "Where every pound goes", "rows": [
                {"label": "Bookings", "amount": 3890, "kind": "gross"},
                {"label": "Platform fees", "amount": 584, "kind": "cost"},
                {"label": "Cleaning and laundry", "amount": 700, "kind": "cost"},
                {"label": "Management", "amount": 467, "kind": "cost"},
                {"label": "Take-home", "amount": 2139, "kind": "total"}]},
            "bars": [0.5, 0.6, 0.7, 0.75, 0.85, 0.95, 1, 0.97, 0.8, 0.7, 0.6, 0.6],
        },
        "copy": {
            "photo_compare": {"hook": "Renting rules *changed*?", "sub": ["Before you sign another tenancy, see what it could take home as a short-term let, like an Airbnb."],
                              "benefits": ["No tenancy to get stuck in", "You stay the owner"], "cta": "Get your free income report", "cta_sub": "Free, in about a minute."},
            "photo_breakdown": {"hook": "Every cost, *shown*", "sub": [], "cta": "Get your free income report", "cta_sub": "Free, in about a minute."},
            "carousel": [
                {"lines": ["Renting rules *changed*?", "Before you sign another tenancy, there's another way to let it."], "object": "rules"},
                {"lines": ["On one 2-bed, the report put the *take-home* at £2,139 a month, against £1,035 in rent from a tenant."], "object": "compare"},
                {"lines": ["Every cost is *taken off* first: platform fees, cleaning and management."], "object": "breakdown"},
                {"lines": ["Your free report shows the *whole picture* before you decide."], "object": "report"},
                {"lines": ["Harbour & Pine runs it for you, and you *stay the owner*."], "object": "offer"},
            ],
            "report_items": ["Short-term let vs a tenant", "Nightly rate and booked nights", "Similar listings nearby"],
        },
        "outputs": outs,
        "out_dir": "out",
    }


def render(b):
    tmp = tempfile.mkdtemp()
    if b["brand"]["logo"]:
        im = Image.new("RGBA", (240, 80), (0, 0, 0, 0))
        ImageDraw.Draw(im).rounded_rectangle((4, 4, 236, 76), radius=20, fill=(31, 78, 121, 255))
        im.save(os.path.join(tmp, b["brand"]["logo"]))
    return tmp, stills.render_all(b, tmp)


class BriefValidation(unittest.TestCase):
    def test_sample_is_valid(self):
        B.validate(sample())

    def bad(self, mutate):
        b = sample()
        mutate(b)
        with self.assertRaises(B.BadBrief):
            B.validate(b)

    def test_unknown_key_refused(self):
        self.bad(lambda b: b.update({"extra": 1}))
        self.bad(lambda b: b["figures"]["right"].update({"note": "x"}))

    def test_bad_colour_and_paths(self):
        self.bad(lambda b: b["brand"].update({"colour": "blue"}))
        self.bad(lambda b: b["brand"].update({"logo": "../logo.png"}))
        self.bad(lambda b: b.update({"out_dir": "/tmp"}))

    def test_carousel_only_square(self):
        self.bad(lambda b: b["outputs"].append({"layout": "carousel_1", "size": "4x5", "file": "x.png"}))

    def test_total_row_last_and_only(self):
        self.bad(lambda b: b["figures"]["breakdown"]["rows"].reverse())

    def test_one_accent_per_line(self):
        self.bad(lambda b: b["copy"]["photo_compare"].update({"hook": "*Two* *accents*"}))

    def test_amounts_are_whole_positive(self):
        self.bad(lambda b: b["figures"]["right"].update({"amount": -5}))
        self.bad(lambda b: b["figures"]["right"].update({"amount": 12.5}))

    def test_cli_refuses_bad_brief_with_code_only(self):
        tmp = tempfile.mkdtemp()
        p = os.path.join(tmp, "brief.json")
        with open(p, "w") as fh:
            json.dump({"version": 2}, fh)
        r = subprocess.run([sys.executable, os.path.join(V2, "stills.py"), "--brief", p], capture_output=True, text=True,
                           env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"})
        self.assertEqual(r.returncode, 2)
        self.assertEqual(r.stderr.strip(), "ERR bad_brief")


class Rendered(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp, cls.m = render(sample())
        cls.tmp_logo, cls.m_logo = render(sample(logo="logo.png", left=False, colour="#f2c94c"))

    def all_files(self):
        return self.m["files"] + self.m_logo["files"]

    def test_every_output_is_the_exact_size(self):
        want = {"1x1": (1080, 1080), "4x5": (1080, 1350), "9x16": (1080, 1920)}
        for tmp, m in ((self.tmp, self.m), (self.tmp_logo, self.m_logo)):
            self.assertEqual(len(m["files"]), 11)
            for f in m["files"]:
                with Image.open(os.path.join(tmp, "out", f["file"])) as im:
                    self.assertEqual(im.size, want[f["size"]], f["file"])

    def test_company_name_on_every_ad(self):
        for f in self.all_files():
            self.assertTrue(any(COMPANY in t["text"] for t in f["texts"]), f["file"])

    def test_every_figure_is_labelled(self):
        for f in self.all_files():
            if any("£" in t["text"] for t in f["texts"]):
                self.assertTrue(any(t["text"] == LABEL for t in f["texts"]), f["file"])

    def test_you_stay_the_owner_on_the_photo_ad_and_the_carousel(self):
        for f in self.all_files():
            if f["layout"] == "photo_compare":
                self.assertTrue(any("You stay the owner" in t["text"] for t in f["texts"]), f["file"])
        self.assertTrue(any("stay the owner" in t["text"] for f in self.m["files"] if f["layout"].startswith("carousel") for t in f["texts"]))

    def test_type_sizes_meet_the_kit_minimums(self):
        for f in self.all_files():
            self.assertGreaterEqual(f["min_px"], 32, f["file"])
            for t in f["texts"]:
                self.assertGreaterEqual(t["px"], MIN[t["role"]], "%s %s" % (f["file"], t["text"]))

    def test_text_inside_the_frame_and_the_reels_safe_zone(self):
        for f in self.all_files():
            self.assertTrue(f["inside_safe"], f["file"])
            for t in f["texts"]:
                x0, y0, x1, y1 = t["box"]
                self.assertTrue(x0 >= 0 and y0 >= 0 and x1 <= f["width"] and y1 <= f["height"], "%s %s" % (f["file"], t["text"]))
                if f["size"] == "9x16":
                    self.assertTrue(270 <= y0 and y1 <= 1250, "%s %s" % (f["file"], t["text"]))

    def test_no_source_brand_word_or_figure_drawn(self):
        for f in self.all_files():
            for t in f["texts"]:
                self.assertNotIn(SOURCE, t["text"].lower())
                for n in SOURCE_FIGURES:
                    self.assertNotIn("£" + n, t["text"])

    def test_only_brief_numbers_are_drawn(self):
        allowed = {"1,035", "2,139", "3,890", "584", "700", "467"}
        for f in self.all_files():
            for t in f["texts"]:
                for part in t["text"].split("£")[1:]:
                    num = part.split()[0].rstrip(".,")
                    self.assertIn(num, allowed, t["text"])

    def test_no_tenant_figure_draws_one_card(self):
        f = next(x for x in self.m_logo["files"] if x["layout"] == "photo_compare")
        self.assertFalse(any("Rent from a tenant" in t["text"] for t in f["texts"]))


class Palette(unittest.TestCase):
    def test_white_type_reads_on_the_dark_card_for_any_colour(self):
        for c in ("#1f4e79", "#f2c94c", "#ffffff", "#000000", "#7fd1ae", "#e63946"):
            p = palette(c)
            self.assertGreaterEqual(contrast(p["deep"], p["on_deep"]), 4.5, c)
            self.assertGreaterEqual(contrast(p["deep"], p["light"]), 4.5, c)
            self.assertGreaterEqual(contrast(p["accent"], p["paper"]), 3.0, c)


if __name__ == "__main__":
    unittest.main()
