"""The plate a logo sits on (ld_common.choose_plate and friends). Run: python3 -m unittest discover -s ad-render/tests"""
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

from PIL import Image, ImageDraw  # noqa: E402

import ld_common as L  # noqa: E402


def transparent_with(colour):
    im = Image.new("RGBA", (120, 60), (0, 0, 0, 0))
    ImageDraw.Draw(im).rectangle((10, 10, 110, 50), fill=colour + (255,))
    return im


class PlateChoice(unittest.TestCase):
    def test_transparent_white_logo_gets_a_dark_plate(self):
        self.assertEqual(L.plate_of_image(transparent_with((255, 255, 255))), "dark")

    def test_transparent_pale_logo_gets_a_dark_plate(self):
        self.assertEqual(L.plate_of_image(transparent_with((240, 240, 235))), "dark")

    def test_transparent_dark_logo_gets_a_white_plate(self):
        self.assertEqual(L.plate_of_image(transparent_with((20, 40, 90))), "white")

    def test_transparent_brand_colour_logo_gets_a_white_plate(self):
        self.assertEqual(L.plate_of_image(transparent_with((200, 30, 30))), "white")

    def test_solid_white_background_logo_gets_a_white_plate(self):
        im = Image.new("RGBA", (120, 60), (255, 255, 255, 255))
        ImageDraw.Draw(im).rectangle((30, 20, 90, 40), fill=(10, 10, 10, 255))
        self.assertEqual(L.plate_of_image(im), "white")

    def test_solid_light_background_never_gets_a_dark_plate(self):
        self.assertEqual(L.plate_of_image(Image.new("RGBA", (50, 50), (250, 250, 250, 255))), "white")

    def test_choose_plate_rule(self):
        self.assertEqual(L.choose_plate(0.5, 1.0), "dark")
        self.assertEqual(L.choose_plate(0.0, 1.0), "white")
        self.assertEqual(L.choose_plate(0.5, 0.05), "white")


class PlatedLogo(unittest.TestCase):
    def test_the_chip_is_dark_for_a_white_see_through_logo(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "logo.png")
            transparent_with((255, 255, 255)).save(path)
            chip = L.load_logo_plated(path, height=60)
        corner = chip.getpixel((chip.width // 2, 3))
        self.assertEqual(corner[:3], L.DARK_PLATE)

    def test_the_chip_is_white_for_a_dark_logo(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "logo.png")
            transparent_with((20, 40, 90)).save(path)
            chip = L.load_logo_plated(path, height=60)
        self.assertEqual(chip.getpixel((chip.width // 2, 3))[:3], (255, 255, 255))


if __name__ == "__main__":
    unittest.main()
