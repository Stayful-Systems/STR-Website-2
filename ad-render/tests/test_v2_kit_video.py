"""Kit videos (1 Dec 2026): v2/kit_video.py draws each scene from the kit's frames. Run with PYTHONDONTWRITEBYTECODE=1."""
import os
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "v2"))
sys.path.insert(0, os.path.join(HERE, ".."))

from PIL import Image  # noqa: E402

import kit_video as KV  # noqa: E402
from video import Canvas, H, W  # noqa: E402

FIG = {
    "left": {"title": "Rent from a tenant", "amount": 1035, "sub": "after the letting agent's fee"},
    "right": {"title": "Short-term let", "amount": 2139, "sub": "take-home, after every fee"},
    "big": {"amount": 2139, "unit": "a month", "caption": "take-home after every fee"},
    "quiet": {"amount": 1430, "unit": "in the quietest month", "caption": "take-home after every fee"},
    "empty": {"title": "Left empty", "amount": 0, "unit": "a month", "sub": "nothing coming in"},
    "breakdown": {"title": "Where every pound goes", "rows": [
        {"label": "Bookings", "amount": 3890, "kind": "gross"}, {"label": "Platform fees", "amount": 584, "kind": "cost"},
        {"label": "Cleaning and laundry", "amount": 700, "kind": "cost"}, {"label": "Take-home", "amount": 2139, "kind": "total"}]},
}


def brief(telling, photo=None):
    return {"brand": {"company": "Harbour & Pine", "colour": "#1F4E79", "logo": None}, "photo": photo,
            "screen_lines": ["Worth it after the mortgage?", "What guests pay", "Take off the fees", "What is left", "Get your free income report"],
            "script": {"lines": [{"start": s} for s in (0.2, 4.0, 8.0, 12.0, 16.0)], "words": []},
            "kit": {"telling": telling, "label": "Example: a 2-bed. Every property is different.", "figures": FIG,
                    "cta": "Get your free income report", "cta_sub": "Free, in about a minute.", "cta_lines": ["Harbour & Pine manages short lets, and you stay the owner."]}}


class KitVideo(unittest.TestCase):
    def test_two_different_proofs_for_every_telling_and_no_race_without_a_tenant_figure(self):
        for t in KV.TELLINGS:
            a, b = KV.proofs(t, FIG)
            self.assertNotEqual(a, b, t)
            no_left = dict(FIG, left=None)
            self.assertNotIn("race", KV.proofs(t, no_left), t)

    def test_every_scene_draws_a_full_frame_inside_the_band_with_and_without_a_photo(self):
        with tempfile.TemporaryDirectory() as d:
            Image.new("RGB", (2048, 1366), (180, 150, 120)).save(os.path.join(d, "photo.jpg"))
            resolve = lambda rel: os.path.join(d, rel)
            for photo in (None, "photo.jpg"):
                for t in KV.TELLINGS:
                    draw, ids = KV.build(brief(t, photo), resolve, 20.0, None)
                    self.assertEqual(len(ids), 5)
                    for ts in (0.1, 4.3, 5.9, 8.2, 12.5, 16.3, 19.0):
                        m = Canvas(None)
                        draw(m, ts)
                        self.assertEqual(m.box, (0, KV.SAFE_TOP, W, KV.SAFE_BOTTOM))
                        cv = Canvas(Image.new("RGB", (W, H), (0, 0, 0)))
                        draw(cv, ts)
                        self.assertNotEqual(cv.im.getpixel((W // 2, 700)), (0, 0, 0), (t, ts))

    def test_a_bad_kit_part_is_a_bad_brief(self):
        b = brief("ledger")
        b["kit"]["telling"] = "neon"
        with self.assertRaises(Exception):
            KV.check_kit(b)


if __name__ == "__main__":
    unittest.main()
