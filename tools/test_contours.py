import unittest

import numpy as np

if __package__:
    from .contours import area2, capital_land, contours, rings
else:
    from contours import area2, capital_land, contours, rings


class ShapeTests(unittest.TestCase):
    def check_shape(self, rows, parts, holes):
        mask = np.array([[c == "#" for c in row] for row in rows])
        self.assertEqual(sum(area2(r) for r in rings(mask)), 2 * mask.sum())
        smooth, raw, islands, voids = contours(mask)
        self.assertEqual((islands, voids), (parts, holes))
        for path in (smooth, raw):
            self.assertEqual(path.count("Z"), parts + holes)

    def test_tiny_islands_and_diagonal_contacts(self):
        self.check_shape(["#..##", ".#...", "..#.."], 4, 0)

    def test_foreign_enclave_with_an_island(self):
        self.check_shape(["#####", "#...#", "#.#.#", "#...#", "#####"], 2, 1)

    def test_thin_land_bridge(self):
        self.check_shape(["##...##", "#######", "##...##"], 1, 0)

    def test_capital_can_be_smaller_than_distant_land(self):
        labels = np.array([[101, 2992, 0, 0], [0, 0, 286, 286], [0, 0, 286, 286]])
        country = labels > 0
        main = capital_land(country, labels, 101)
        np.testing.assert_array_equal(main, np.isin(labels, [101, 2992]))
        np.testing.assert_array_equal(country, labels > 0)

    def test_missing_capital_is_not_replaced_by_largest_region(self):
        labels = np.array([[286, 286], [0, 0]])
        with self.assertRaises(ValueError):
            capital_land(labels > 0, labels, 101)

    def test_all_small_masks_round_trip(self):
        # contours raises if rasterising the traced boundaries differs from the mask.
        for bits in range(1, 512):
            mask = np.array([bool(bits & 1 << n) for n in range(9)]).reshape((3, 3))
            with self.subTest(bits=bits):
                contours(mask)


if __name__ == "__main__":
    unittest.main()
