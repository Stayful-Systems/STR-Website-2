"""v2 stills, three different angles (30 Nov 2026): the new photo layouts (big number, ledger, year), the 'empty' and
'quietest' tellings, the carousel's new pictures, and the three looks (paper, sage, dark) on any brand colour.

Run: PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s ad-render/tests
"""
import os
import re
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "v2"))

from PIL import Image  # noqa: E402

import brief as B  # noqa: E402
from palette import contrast, palette  # noqa: E402
from test_v2_stills import COMPANY, LABEL, MIN, render, sample  # noqa: E402

LAYOUTS = ("photo_compare", "photo_breakdown", "photo_big", "photo_ledger", "photo_year")
OBJECTS = ("empty", "quiet", "big", "year", "compare")


def story(look_photo="dark", look_car="sage", telling="quietest", colour="#1f4e79", objects=OBJECTS, sizes=("1x1", "9x16")):
    b = sample(colour=colour)
    b["figures"]["quiet"] = {"amount": 1120, "unit": "in the quietest month", "caption": "take-home after every fee"}
    b["figures"]["empty"] = {"title": "Left empty", "amount": 0, "unit": "a month", "sub": "nothing coming in"}
    outs = []
    for k, layout in enumerate(LAYOUTS):
        for s in sizes:
            outs.append({"layout": layout, "size": s, "file": "p%d-%s.png" % (k, s), "look": look_photo, "telling": telling,
                         "copy": "photo_compare" if k % 2 == 0 else "photo_breakdown"})
    outs.append({"layout": "photo_compare", "size": "4x5", "file": "empty-4x5.png", "look": look_photo, "telling": "empty"})
    for i in range(1, 6):
        outs.append({"layout": "carousel_%d" % i, "size": "1x1", "file": "c%d.png" % i, "look": look_car})
    b["outputs"] = outs
    for i, obj in enumerate(objects[:3]):
        b["copy"]["carousel"][i + 1]["object"] = obj
    return b


class StoryBrief(unittest.TestCase):
    def test_valid_and_closed(self):
        B.validate(story())
        for bad in (lambda b: b["outputs"][0].update({"look": "neon"}), lambda b: b["outputs"][0].update({"telling": "later"}),
                    lambda b: b["outputs"][0].update({"copy": "carousel"}), lambda b: b["figures"]["empty"].update({"amount": 5}),
                    lambda b: b["figures"].pop("quiet"), lambda b: b["figures"].update({"bars": None})):
            b = story()
            bad(b)
            with self.assertRaises(B.BadBrief):
                B.validate(b)

    def test_older_brief_still_valid(self):
        B.validate(sample())


class StoryRendered(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.runs = []
        cls.runs.append(render(story("dark", "sage", sizes=("4x5",))))
        for photo, car, colour in (("dark", "sage", "#1f4e79"), ("sage", "dark", "#f2c94c"), ("paper", "dark", "#2f5c26")):
            for sizes in (("1x1", "9x16"), ("4x5",)):
                cls.runs.append(render(story(photo, car, colour=colour, sizes=sizes)))
        cls.runs.append(render(story("dark", "sage", objects=("year", "big", "compare"), sizes=("4x5",))))

    def files(self):
        for tmp, m in self.runs:
            for f in m["files"]:
                yield tmp, f

    def test_every_picture_is_drawn_at_its_size(self):
        want = {"1x1": (1080, 1080), "4x5": (1080, 1350), "9x16": (1080, 1920)}
        for tmp, f in self.files():
            with Image.open(os.path.join(tmp, "out", f["file"])) as im:
                self.assertEqual(im.size, want[f["size"]], f["file"])

    def test_company_label_and_type_minimums(self):
        for _, f in self.files():
            texts = f["texts"]
            self.assertTrue(any(COMPANY in t["text"] for t in texts), f["file"])
            if any("£" in t["text"] for t in texts):
                self.assertTrue(any(t["text"] == LABEL for t in texts), "%s shows a £ without the label" % f["file"])
            for t in texts:
                self.assertGreaterEqual(t["px"], MIN[t["role"]], "%s %r" % (f["file"], t["text"]))
            self.assertTrue(f["inside_safe"], f["file"])

    def test_only_the_example_numbers_and_the_empty_zero(self):
        allowed = {"1,035", "2,139", "3,890", "584", "700", "467", "1,120", "0"}
        for _, f in self.files():
            for t in f["texts"]:
                for n in re.findall(r"£([\d,]+)", t["text"]):
                    self.assertIn(n, allowed, f["file"])

    def test_the_tellings_draw_their_own_figure(self):
        tmp, m = self.runs[0]
        by = {f["file"]: " ".join(t["text"] for t in f["texts"]) for f in m["files"]}
        self.assertIn("£1,120", by["p2-4x5.png"], "photo_big on the quietest telling shows the quietest month")
        self.assertIn("£0", by["empty-4x5.png"], "the empty telling shows nothing coming in")
        self.assertIn("Left empty", by["empty-4x5.png"])
        self.assertIn("Take-home", by["p3-4x5.png"], "the ledger shows every row")

    def test_looks_change_the_page(self):
        tmp, m = self.runs[0]
        with Image.open(os.path.join(tmp, "out", "p0-4x5.png")) as dark, Image.open(os.path.join(tmp, "out", "c1.png")) as sage:
            self.assertLess(sum(dark.convert("RGB").getpixel((540, 1300))), 200, "the dark page is dark")
            self.assertGreater(sum(sage.convert("RGB").getpixel((540, 1060))), 450, "the sage page is light")


class Looks(unittest.TestCase):
    def test_page_type_reads_on_every_look_and_colour(self):
        for colour in ("#1f4e79", "#f2c94c", "#2f5c26", "#111111", "#ffffff", "#b9d5c6", "#e63946"):
            for look in ("paper", "sage", "dark"):
                p = palette(colour, look)
                self.assertGreaterEqual(contrast(p["on_page"], p["page"]), 7, (colour, look))
                self.assertGreaterEqual(contrast(p["on_page2"], p["page"]), 4.5, (colour, look))
                self.assertGreaterEqual(contrast(p["page_accent"], p["page"]), 3, (colour, look))
                self.assertGreaterEqual(contrast(p["on_btn"], p["btn"]), 4.5, (colour, look))

    def test_paper_is_the_look_a_brief_always_had(self):
        p = palette("#1f4e79", "paper")
        self.assertEqual((p["page"], p["on_page"], p["page_accent"], p["page_strong"], p["btn"]), (p["paper"], p["ink"], p["accent"], p["deep"], p["deep"]))

    def test_unknown_look_refused(self):
        with self.assertRaises(ValueError):
            palette("#1f4e79", "neon")


if __name__ == "__main__":
    unittest.main()
