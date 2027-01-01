import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

if __package__:
    from .capitals import _capital_at_start, read_capitals
else:
    from capitals import _capital_at_start, read_capitals


class CapitalTests(unittest.TestCase):
    def test_exact_date_and_unrelated_nested_assignments(self):
        source = """
            capital = 12
            1444.11.11 = { capital = 23 }
            1443.3.2 = { capital = 34 }
            1444.11.11 = { capital = 45 monarch = { capital = 56 } }
            1444.11.12 = { capital = 67 }
            fixed_capital = 78
            # capital = 89
        """
        self.assertEqual(_capital_at_start(source), "45")

    def test_city_names_with_spaces_comments_and_quotes(self):
        self.assertEqual(_capital_at_start('capital = "Town #3" # }'), "Town #3")
        self.assertEqual(_capital_at_start('capital=Town'), "Town")
        self.assertIsNone(_capital_at_start('#capital = "Town"'))

    def test_join_and_report_fallbacks(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            for directory in ("history/countries", "history/provinces",
                              "common/country_tags", "localisation"):
                (root / directory).mkdir(parents=True)
            (root / "common/country_tags/00.txt").write_text(
                'AAA = "a.txt"\nBBB = "b.txt"\nCCC = "c.txt"', encoding="ascii")
            (root / "localisation/names_l_english.yml").write_text(
                'l_english:\n AAA:0 "A"\n BBB:1 "B"\n CCC:0 "C"\n PROV2:0 "North"',
                encoding="utf-8-sig")
            for tag in ("AAA", "BBB", "CCC"):
                (root / f"history/countries/{tag} - Example.txt").write_text(
                    "capital = 1", encoding="ascii")
            (root / "history/provinces/1-One.txt").write_text(
                'capital = "São Paulo"', encoding="cp1252")
            (root / "history/provinces/2-Two.txt").write_text(
                '#capital = "Obsolete"', encoding="ascii")
            records, report = read_capitals(root, {1: "AAA", 2: "BBB", 3: "CCC", 4: "CCC"})
            self.assertEqual(records["AAA"], dict(capital_id=1, capital_name="São Paulo",
                                                  name_en="A"))
            self.assertEqual(records["BBB"], dict(capital_id=2, capital_name="North",
                                                  name_en="B"))
            self.assertEqual(len(report["fallbacks"]), 2)
            self.assertNotIn("CCC", records)
            self.assertEqual(report["issues"][0]["tag"], "CCC")
            json.dumps(report)


if __name__ == "__main__":
    unittest.main()
