"""Batch 68 Phase 3b: the two frame-one layouts of each lead database video. Run: PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s ad-render/tests"""
import os
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

from PIL import Image, ImageDraw  # noqa: E402

import ld_common as L  # noqa: E402
import loupe  # noqa: E402
import report_walk  # noqa: E402
from video import Canvas, W  # noqa: E402


def _page(path, dark=False):
    im = Image.new("RGB", (1191, 1540), (205, 215, 175))
    d = ImageDraw.Draw(im)
    d.rectangle((40, 460, 1150, 800), fill=(24, 36, 28))
    d.rectangle((40, 150, 700, 230), fill=(40, 50, 40))
    im.save(path)


def _brief(tmp, fmt):
    for i in range(1, 5):
        _page(os.path.join(tmp, "page-%d.png" % i))
    Image.new("RGB", (780, 1688), (255, 255, 255)).save(os.path.join(tmp, "phone-1.png"))
    Image.new("RGB", (780, 1688), (250, 250, 250)).save(os.path.join(tmp, "phone-2.png"))
    b = {
        "version": 2, "concept_id": "x", "format": fmt, "brand": {"company": "Harbour & Pine", "colour": "#1F4E5F", "logo": None},
        "base": "#F5F4ED", "screen_lines": ["Landlords in Bristol: free short-let income report", "two", "three", "four", "Get your free income report"],
        "figure_label": None, "stamp": "Example report", "report_pages": ["page-%d.png" % i for i in range(1, 5)],
        "phone_frames": ["phone-1.png", "phone-2.png"] if fmt == "phone_recording" else [],
        "targets": [{"page": 2, "x": 0.04, "y": 0.28, "w": 0.92, "h": 0.22}, {"page": 0, "x": 0.04, "y": 0.54, "w": 0.92, "h": 0.22}, {"page": 3, "x": 0.04, "y": 0.78, "w": 0.92, "h": 0.22}] if fmt == "loupe" else [],
        "script": {"lines": [{"start": s} for s in (0.2, 4.0, 8.0, 12.0, 16.0)], "words": []},
        "audio": "a.mp3", "out_dir": "out", "out_prefix": "phone" if fmt == "phone_recording" else "loupe",
    }
    b["rgb"] = L.theme.parse_hex("#1F4E5F")
    b["base_rgb"] = L.theme.parse_hex(b["base"])
    return b


def _first_frame(tmp, fmt, variant):
    brief = _brief(tmp, fmt)
    if variant is not None:
        brief["frame_variant"] = variant
    pal = L.palette_v2(brief["rgb"], brief["base_rgb"])
    mod = report_walk if fmt == "phone_recording" else loupe
    draw, _ = mod.build(brief, L.resolver(os.path.join(tmp, "brief.json")), 20.0, pal)
    cv = Canvas(L.background(pal))
    draw(cv, 0.4)
    return cv.im, cv.box


def _dark_share(im):
    small = im.convert("L").resize((108, 192))
    px = list(small.getdata())
    return sum(1 for v in px if v < 64) / len(px)


class Variant(unittest.TestCase):
    def test_a_missing_or_odd_variant_reads_as_a(self):
        self.assertEqual(L.frame_variant({}), "a")
        self.assertEqual(L.frame_variant({"frame_variant": "z"}), "a")
        self.assertEqual(L.frame_variant({"frame_variant": None}), "a")
        self.assertEqual(L.frame_variant({"frame_variant": "a"}), "a")
        self.assertEqual(L.frame_variant({"frame_variant": "b"}), "b")

    def test_each_video_draws_a_different_frame_one_for_a_and_for_b(self):
        with tempfile.TemporaryDirectory() as tmp:
            for fmt in ("phone_recording", "loupe"):
                a, _ = _first_frame(tmp, fmt, "a")
                b, _ = _first_frame(tmp, fmt, "b")
                default, _ = _first_frame(tmp, fmt, None)
                self.assertNotEqual(a.tobytes(), b.tobytes(), fmt)
                self.assertEqual(a.tobytes(), default.tobytes(), "no variant is a")

    def test_the_phone_video_opens_on_a_big_dark_recording_stage_in_a_and_not_in_b(self):
        with tempfile.TemporaryDirectory() as tmp:
            a, _ = _first_frame(tmp, "phone_recording", "a")
            b, _ = _first_frame(tmp, "phone_recording", "b")
            la = _dark_share(a)
            self.assertGreater(la, 0.2, "a dark recording stage is a big share of the frame")
            self.assertLess(_dark_share(b), la - 0.15)

    def test_frame_one_stays_inside_the_content_band_for_both_variants(self):
        with tempfile.TemporaryDirectory() as tmp:
            for fmt in ("phone_recording", "loupe"):
                for v in ("a", "b"):
                    _im, box = _first_frame(tmp, fmt, v)
                    self.assertGreaterEqual(box[1], 270, (fmt, v))
                    self.assertLessEqual(box[3], 1250 + 40, (fmt, v))

    def test_the_two_videos_do_not_share_a_frame_one_layout(self):
        with tempfile.TemporaryDirectory() as tmp:
            for v in ("a", "b"):
                p, _ = _first_frame(tmp, "phone_recording", v)
                q, _ = _first_frame(tmp, "loupe", v)
                self.assertNotEqual(p.tobytes(), q.tobytes())

    def test_scenes_after_the_first_do_not_depend_on_the_variant(self):
        with tempfile.TemporaryDirectory() as tmp:
            for fmt in ("phone_recording", "loupe"):
                imgs = []
                for v in ("a", "b"):
                    brief = _brief(tmp, fmt)
                    brief["frame_variant"] = v
                    pal = L.palette_v2(brief["rgb"], brief["base_rgb"])
                    mod = report_walk if fmt == "phone_recording" else loupe
                    draw, _ = mod.build(brief, L.resolver(os.path.join(tmp, "brief.json")), 20.0, pal)
                    cv = Canvas(L.background(pal))
                    draw(cv, 9.0)
                    imgs.append(cv.im.tobytes())
                self.assertEqual(imgs[0], imgs[1], fmt)


class Helpers(unittest.TestCase):
    def test_the_dark_recording_stage_is_neutral_not_the_brand_colour(self):
        st = L.rec_stage(W, 700, L.palette_v2((31, 78, 95), (245, 244, 237)), radius=0)
        self.assertEqual(st.getpixel((W // 2, 500))[:3], L.REC_DARK)
        self.assertNotEqual(L.REC_DARK, (31, 78, 95))

    def test_dim_and_wash_only_change_brightness(self):
        im = Image.new("RGB", (4, 4), (200, 100, 50))
        self.assertEqual(L.dim(im, 0.5).getpixel((0, 0)), (100, 50, 25))
        self.assertEqual(L.wash(im, 1.0).getpixel((0, 0)), (255, 255, 255))


if __name__ == "__main__":
    unittest.main()
