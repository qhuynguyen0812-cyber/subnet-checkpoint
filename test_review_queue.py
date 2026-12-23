"""Exercise queue decisions against the public recordings and controlled cases."""
import contextlib
import io
import itertools
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import review_queue as queue
from compare_tickets import compare_tickets
from test_compare_tickets import sample, examples, saved

DOCS = Path(__file__).parent / "docs"
REAL = [DOCS / f"sn{n}.json" for n in ("46-ticket", "120-ticket", "46-browser", "3-ticket")]


class QueueTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)

    def file(self, name, item):
        path = self.home / name
        content = item if type(item) is bytes else json.dumps(item).encode("utf8")
        path.write_bytes(content)
        return path

    def test_four_public_recordings_without_network(self):
        with patch("socket.socket.connect", side_effect=AssertionError("unexpected network")):
            r = queue.review(REAL)
        self.assertEqual(r["suggestions"], [[1, 3]])
        self.assertEqual(r["checked_pairs"], 1)
        self.assertEqual(r["possible_pairs"], 6)
        self.assertTrue(r["requires_human_review"])
        self.assertEqual(r["pairs"][0]["shared_heights"], [9650156, 9650157])
        self.assertEqual(r["actions"], {"review_together": 2, "check_individually": 2})

    def test_one_replay_per_input(self):
        with patch.object(queue, "_index", wraps=queue._index) as idx:
            queue.review(REAL)
        self.assertEqual(idx.call_count, 4)

    def test_permutation_preserves_pair(self):
        for order in itertools.permutations(REAL):
            r = queue.review(order)
            [pair] = r["suggestions"]
            self.assertEqual({order[n-1] for n in pair}, {REAL[0], REAL[2]})

    def test_reexport_is_not_independent(self):
        item = saved("sn46-ticket.json")
        item["note"] = "Private routing name"
        second = self.file("secret.json", item)
        r = queue.review([REAL[0], second, REAL[2]])
        self.assertEqual(r["tickets"][1]["copy_of"], 1)
        self.assertEqual(r["suggestions"], [[1, 3]])
        self.assertIn("Repeated attachment of input 1", queue.markdown(r))

    def test_no_private_metadata_or_paths(self):
        item = saved("sn46-browser.json")
        item["note"] = "DO_NOT_PRINT"
        r = queue.review([REAL[0], self.file("DO_NOT_PRINT", item), self.home/"DO_NOT_PRINT-2"])
        for s in [json.dumps(r), queue.markdown(r)]:
            for marker in ["DO_NOT_PRINT", "responses", str(self.home), "archive_probes", "child_parent_hashes"]:
                self.assertNotIn(marker, s)

    def test_nontransitive_three_reports(self):
        # The third sample outside the shared boundary contradicts the other long search.
        a, b, c = self.disputed_set()
        for order in itertools.permutations([a, b, c]):
            r = queue.review(order)
            self.assertFalse(r["suggestions"])
            self.assertEqual(r["actions"]["check_disagreement"], 2)
            self.assertEqual(sum(p.get("withheld", False) for p in r["pairs"]), 2)
            self.assertIn("raw at 13", queue.markdown(r))
            self.assertNotIn("Inspect together.", queue.markdown(r))

    def disputed_set(self):
        v = ["0x0000", "0x0100", "0x0200", "0x0300"]
        return [self.file("a", sample(v, "Tempo")),
                self.file("b", sample(v, "Tempo", end=11)),
                self.file("c", sample(v[:3] + ["0x0400"], "Tempo"))]

    def test_bad_record_does_not_hide_other_scopes(self):
        r = queue.review([self.file("empty", b""), *REAL, *self.disputed_set()])
        self.assertEqual(r["suggestions"], [[2, 4]])
        self.assertEqual(r["actions"]["request_new_ticket"], 1)
        self.assertEqual(r["actions"]["check_disagreement"], 2)
        self.assertEqual(r["checked_pairs"], 4)

    def test_unsupported_or_corrupt_ticket(self):
        changed = saved("sn46-ticket.json")
        changed["observation"]["status"] = "equal_endpoints"
        short = saved("sn46-browser.json")
        short["responses"]["archive"].pop()
        files = [self.file(str(i), value) for i, value in enumerate([
            changed, short, b"\xff", b'{"a":1,"a":2}', b'{"bad":NaN}',
            None, "text", b" " * (1024*1024 + 1), [False], b"{", b'{"field":3.4}'])]
        files += [self.home, self.home / "missing"]
        r = queue.review(files)
        self.assertEqual(r["actions"], {"request_new_ticket": len(files)})
        self.assertFalse(r["suggestions"])

    def test_legacy_results_match(self):
        for name, a, b, expected in examples():
            with self.subTest(name=name):
                r = queue.review([self.file("a", a), self.file("b", b)])
                if a == b:
                    self.assertEqual(r["tickets"][1]["copy_of"], 1)
                elif expected == "different_scope":
                    self.assertFalse(r["pairs"])
                else:
                    self.assertEqual(r["pairs"][0]["status"], expected)
                    self.assertEqual(compare_tickets(a, b)["status"], expected)
                    self.assertTrue(queue.markdown(r))

    def test_limits(self):
        for n in (0, 1, 17):
            with self.assertRaises(ValueError):
                queue.review([REAL[0]] * n)
        r = queue.review(REAL * 4)
        self.assertEqual(r["checked_pairs"], 1)
        self.assertEqual(r["actions"]["repeated_attachment"], 12)

    def cli(self, paths, option=None):
        stream = io.StringIO()
        with contextlib.redirect_stdout(stream):
            code = queue.main(([option] if option else []) + list(map(str, paths)))
        return code, stream.getvalue()

    def test_cli(self):
        code, body = self.cli(REAL)
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(body), queue.review(REAL))
        code, text = self.cli(REAL, "--markdown")
        self.assertEqual((code, text), (0, queue.markdown(queue.review(REAL)) + "\n"))
        self.assertEqual(self.cli(self.disputed_set())[0], 1)
        self.assertEqual(self.cli([*self.disputed_set(), self.home])[0], 2)

    def test_upgrade_has_no_gap_and_no_new_change(self):
        real = DOCS / "sn46-upgrade-601.json"
        for order in itertools.permutations([real, REAL[2]]):
            code, raw = self.cli(order)
            self.assertEqual(code, 0)
            r = json.loads(raw)
            i = order.index(real)
            self.assertEqual(r["tickets"][i]["action"], "equal_adjacent")
            self.assertIsNone(r["tickets"][i]["pair"])
            self.assertEqual(r["pairs"][0]["equal_adjacent"], [i + 1])
            self.assertEqual(r["pairs"][0]["unresolved_range"], [])
            self.assertEqual(r["suggestions"], [])
            note = queue.markdown(r)
            self.assertIn("9773891 -> 9773892", note)
            self.assertIn("No intervening block", note)
            self.assertNotIn("narrower", note)
            self.assertNotIn("0x", note)

    def test_matching_storage_with_a_gap_and_without_one(self):
        short = self.file("short", sample(["0x01", "0x01"]))
        wide = self.file("wide", sample(["0x01", "0x00", "0x01"]))
        r = queue.review([short, wide, short])
        self.assertEqual(r["actions"], dict(equal_adjacent=1, request_range=1, repeated_attachment=1))
        self.assertEqual(r["pairs"][0]["unresolved_range"], [2])
        self.assertIn("Check the gap", queue.markdown(r))
        self.assertEqual(self.cli([short, wide])[0], 1)

    def test_absent_adjacent_is_not_an_explicit_value(self):
        absent = self.file("absent", sample([None, None], "Tempo"))
        zero = self.file("zero", sample(["0x0000", "0x0000"], "Tempo"))
        r = queue.review([absent, zero, absent])
        self.assertEqual(r["actions"], dict(check_disagreement=2, repeated_attachment=1))
        self.assertFalse(r["suggestions"])
        self.assertEqual(r["pairs"][0]["status"], "conflict")
        self.assertNotIn("No intervening block", queue.markdown(r))

    def test_upgrade_unsupported_and_corrupt_skipped(self):
        real = DOCS / "sn46-upgrade-601.json"
        modified = saved(real.name)
        modified["responses"]["archive"][7][2]["specVersion"] = 603
        missing = saved(real.name)
        missing["responses"]["archive"].pop()
        paths = [real, self.file("future", modified), self.file("partial", missing), *REAL]
        code, body = self.cli(paths)
        self.assertEqual(code, 2)
        r = json.loads(body)
        self.assertEqual(r["suggestions"], [[4, 6]])
        self.assertEqual(r["actions"]["request_new_ticket"], 2)
        self.assertEqual(r["tickets"][0]["action"], "equal_adjacent")

    def test_equal_endpoints(self):
        src = self.file("same", sample(["0x01", "0x00", "0x01"]))
        code, body = self.cli([src, REAL[1]])
        self.assertEqual(code, 1)
        self.assertEqual(json.loads(body)["tickets"][0]["action"], "request_range")


if __name__ == "__main__":
    unittest.main()
