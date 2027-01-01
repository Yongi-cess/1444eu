"""Tests for the ownership parser, without any dependence on game files."""

import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

if __package__:
    from .owners import _owner_at_start, read_owners
else:
    from owners import _owner_at_start, read_owners


class OwnershipTests(unittest.TestCase):
    def test_date_inclusive_unordered_events_and_ties(self):
        source = """
            owner = ABC
            1444.11.11 = { owner = DEF }
            1444.11.12 = { owner = GHI }
            1444.11.11 = { controller=REB owner="J01" }
            1444.9.9 = { owner = KLM }
        """
        self.assertEqual(_owner_at_start(source), "J01")

    def test_only_direct_owner_at_the_correct_scope_counts(self):
        source = """
            owner = SWE  # } owner = DAN
            name = "owner = FRA # }"
            controller = NOR add_core = DAN
            foo = { owner = MOS }
            1444.1.1 = { revolt = { owner = FRA } controller = REB }
        """
        self.assertEqual(_owner_at_start(source), "SWE")

    def test_unowned(self):
        self.assertIsNone(_owner_at_start("owner=CAS 1444.1.1={owner=---}"))
        self.assertIsNone(_owner_at_start("add_core=POR 1500.1.1={owner=POR}"))

    def test_duplicate_ids_and_malformed_inputs_are_reported(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            directory = root / "history" / "provinces"
            directory.mkdir(parents=True)
            for name in ("1-A", "1 - B", "2 - C", "invalid"):
                (directory / f"{name}.txt").write_bytes(b"owner = FRA")
            (directory / "3-D.txt").write_bytes(b"1444.1.1={owner=POR")
            owners, report = read_owners(root)
            self.assertEqual(owners, {2: "FRA"})
            self.assertEqual(len(report["issues"]), 3)


if __name__ == "__main__":
    unittest.main()
