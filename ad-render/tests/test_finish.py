"""Batch 68 Phase 3b part ii: the professional finish (loudness, edge check, logo contrast, first frame). Run:
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s ad-render/tests"""
import os
import subprocess
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

from PIL import Image, ImageDraw  # noqa: E402

import ld_common as L  # noqa: E402
import report_walk  # noqa: E402
from test_frame_variants import _brief  # noqa: E402
from video import H, W  # noqa: E402


def _voice(path, seconds=7):
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "sine=f=220:d=%d" % seconds, "-af", "tremolo=f=4:d=0.8,volume=-31dB", "-ar", "44100", path], check=True)


class Loudness(unittest.TestCase):
    def test_normalised_voice_is_within_1_lu_of_minus_14_and_never_clips(self):
        with tempfile.TemporaryDirectory() as tmp:
            src, dst = os.path.join(tmp, "v.wav"), os.path.join(tmp, "n.wav")
            _voice(src)
            L.normalise_audio(src, dst, lead=0.2)
            lufs, peak = L.measure_loudness(dst)
            self.assertLessEqual(abs(lufs - (-14.0)), 1.0, lufs)
            self.assertLessEqual(peak, -1.0, peak)

    def test_a_rendered_video_carries_the_normalised_voice(self):
        with tempfile.TemporaryDirectory() as tmp:
            brief = _brief(tmp, "phone_recording")
            _voice(os.path.join(tmp, "a.mp3"), 7)
            brief["audio"] = "a.mp3"
            words = [{"text": t, "start": 0.3 + i * 0.5, "end": 0.7 + i * 0.5} for i, t in enumerate("Landlords in Bristol here is a free report on what you get".split())]
            brief["script"] = {"lines": [{"start": s} for s in (0.3, 1.5, 3.0, 4.5, 5.8)], "words": words}
            L.encode(brief, L.resolver(os.path.join(tmp, "brief.json")), report_walk.build)
            lufs, peak = L.measure_loudness(os.path.join(tmp, "out", "phone_9x16.mp4"))
            self.assertLessEqual(abs(lufs - (-14.0)), 1.0, lufs)
            self.assertLessEqual(peak, -1.0, peak)

    def test_the_voice_file_is_cut_so_the_first_word_lands_within_a_fifth_of_a_second(self):
        self.assertAlmostEqual(L.lead_trim(0.3), 0.2)
        self.assertEqual(L.lead_trim(0.05), 0.0)
        shifted = L.shift_script({"words": [{"text": "a", "start": 0.5, "end": 0.9}], "lines": [{"start": 0.5}]}, 0.4)
        self.assertAlmostEqual(shifted["words"][0]["start"], 0.1)
        self.assertAlmostEqual(shifted["lines"][0]["start"], 0.1)


class EdgeCheck(unittest.TestCase):
    wins = L.frame_windows({"4x5": 88, "1x1": 222})

    def test_a_box_inside_passes(self):
        self.assertFalse(L.text_cut_off([(60, 392, 1020, 520), (40, 1100, 1040, 1250)], self.wins))

    def test_a_box_past_the_edge_is_caught(self):
        self.assertTrue(L.text_cut_off([(-10, 400, 500, 480)], self.wins))
        self.assertTrue(L.text_cut_off([(60, 400, W + 6, 480)], self.wins))
        self.assertTrue(L.text_cut_off([(10, 400, 500, 480)], self.wins), "inside the frame but inside the margin")

    def test_a_box_cut_by_a_crop_is_caught(self):
        self.assertTrue(L.text_cut_off([(60, 1300, 1000, 1400)], self.wins))   # runs past the 1:1 crop's bottom (222 + 1080)


class LogoContrast(unittest.TestCase):
    def _logo(self, tmp, bg, ink):
        im = Image.new("RGBA", (200, 100), bg)
        ImageDraw.Draw(im).rectangle((40, 30, 160, 70), fill=ink)
        p = os.path.join(tmp, "l.png")
        im.save(p)
        return p

    def test_a_logo_that_matches_its_plate_is_caught(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertTrue(L.logo_unseen(self._logo(tmp, (252, 252, 252, 255), (250, 250, 250, 255))))

    def test_a_visible_logo_passes(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertFalse(L.logo_unseen(self._logo(tmp, (255, 255, 255, 255), (20, 60, 90, 255))))
            self.assertFalse(L.logo_unseen(self._logo(tmp, (0, 0, 0, 0), (255, 255, 255, 255))), "white on nothing gets the dark plate")

    def test_an_unseen_logo_fails_the_render_with_a_plain_code(self):
        with tempfile.TemporaryDirectory() as tmp:
            brief = _brief(tmp, "phone_recording")
            self._logo(tmp, (252, 252, 252, 255), (250, 250, 250, 255))
            brief["brand"]["logo"] = "l.png"
            _voice(os.path.join(tmp, "a.mp3"), 3)
            with self.assertRaises(L.CheckFailed) as cm:
                L.encode(brief, L.resolver(os.path.join(tmp, "brief.json")), report_walk.build)
            self.assertEqual((cm.exception.code, cm.exception.check), ("render_failed", "logo_unseen"))


class FirstFrame(unittest.TestCase):
    def test_frame_one_is_not_empty_for_both_videos_and_variants(self):
        import loupe
        from video import Canvas
        with tempfile.TemporaryDirectory() as tmp:
            for fmt, mod in (("phone_recording", report_walk), ("loupe", loupe)):
                for v in ("a", "b"):
                    brief = _brief(tmp, fmt)
                    brief["frame_variant"] = v
                    pal = L.palette_v2(brief["rgb"], brief["base_rgb"])
                    draw, _ = mod.build(brief, L.resolver(os.path.join(tmp, "brief.json")), 20.0, pal)
                    cv = Canvas(L.background(pal))
                    draw(cv, 0.0)
                    self.assertGreater(L.non_base_share(cv.im, pal["base"]), L.FIRST_FRAME_MIN_SHARE, (fmt, v))

    def test_an_empty_ground_scores_zero(self):
        self.assertLess(L.non_base_share(Image.new("RGB", (W, H), (245, 244, 237)), (245, 244, 237)), 0.01)


class Captions(unittest.TestCase):
    def test_every_word_has_the_same_gap_and_a_lit_word_does_not_move(self):
        words = [{"text": t, "start": i * 0.4, "end": i * 0.4 + 0.3} for i, t in enumerate("Landlords in Bristol here".split())]
        pal = {"plate": (255, 255, 255), "panel_text": (17, 17, 17), "mark": (31, 78, 95), "mark_text": (255, 255, 255)}
        page = L.build_pages_even(words, pal)[0]
        f = L.font("semi", page.size)
        gap = f.getlength(" ") + 2 * L.MARK_PAD
        xs = [dx + L.MARK_PAD + 1 for _mk, dx, _dy in page.marks]
        ends = [x + f.getlength(w["text"]) for x, w in zip(xs, page.words)]
        for e, nx in zip(ends, xs[1:]):
            self.assertAlmostEqual(nx - e, gap, places=3)


if __name__ == "__main__":
    unittest.main()
