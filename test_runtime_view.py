"""Reproducible BTCLI and Subtensor V3 comparisons, with no network calls."""
from copy import deepcopy
import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest

from checkpoint import FINNEY
from runtime_view import (FIELDS, METHOD, Reader, capture, cli_values, compare,
                          main, params, read_json, simulate, unpack)

DOC = Path(__file__).parent / "docs"
CASES = {
    "sn46": ("sn46-ticket", 46, [9650156, 9650157], [498, 498]),
    "sn3": ("sn3-ticket", 3, [9765289, 9765290], [600, 600]),
    "upgrade": ("sn46-upgrade-601", 46, [9773891, 9773892], [600, 601]),
}
FLAG = "commit_reveal_weights_enabled"
RATE = "weights_rate_limit"


def pair(key="sn46"):
    return (read_json(DOC / (CASES[key][0] + ".json")),
            read_json(DOC / "btcli" / (key + "-runtime.json")))


def report(flag=False, rate=100, tempo=360):
    return [{"hyperparameter": name, "value": raw, "normalized_value": 0.077}
            for name, raw in zip(FIELDS, [tempo, rate, flag])]


def compact(value):
    if value < 64:
        return bytes([value * 4])
    if value < 16384:
        return (value * 4 + 1).to_bytes(2, "little")
    if value < 2**30:
        return (value * 4 + 2).to_bytes(4, "little")
    width = (value.bit_length() + 7) // 8
    return bytes([3 + 4 * (width - 4)]) + value.to_bytes(width, "little")


BASE = [("tempo", 1, compact(360)), (RATE, 3, compact(100)), (FLAG, 0, b"\x00")]


def response(rows):
    result = b"\x01" + compact(len(rows))
    for name, tag, value in rows:
        result += compact(len(name)) + name.encode("ascii") + bytes([tag]) + value
    return "0x" + result.hex()


def mock_pair(key="sn46", change=None):
    ticket, recording = pair(key)
    _, subnet, heights, versions = CASES[key]
    blocks = [row[1][2] for row in recording["responses"]["archive"]]
    replies = []
    for host in ("archive", "onfinality"):
        head = "0x" + "7" * 64
        replies.extend([(host, "chain_getBlockHash", [0], FINNEY),
                        (host, "chain_getFinalizedHead", [], head),
                        (host, "chain_getHeader", [head], {"number": hex(heights[-1] + 1)})])
        for i, block in enumerate(blocks):
            replies.append((host, "chain_getBlockHash", [heights[i]], block))
            if i == 1:
                replies.append((host, "chain_getHeader", [block],
                                {"number": hex(heights[i]), "parentHash": blocks[0]}))
            replies.append((host, "state_getRuntimeVersion", [block],
                            {"specName": "node-subtensor", "specVersion": versions[i]}))
            replies.append((host, "state_call", params(subnet, block),
                            recording["responses"][host][i][2]))

    def rpc(host, method, args):
        h, op, arguments, ret = replies.pop(0)
        if (h, op, arguments) != (host, method, args):
            raise AssertionError((host, method, args))
        return change(method, args, ret) if change and host == "onfinality" else ret

    return ticket, recording, rpc, replies


class RecordedPair(unittest.TestCase):
    def test_three_recorded_snapshots(self):
        for name, (_, subnet, heights, versions) in CASES.items():
            with self.subTest(name=name):
                t, r = pair(name)
                got = compare(t, r, report())
                self.assertEqual(got["netuid"], subnet)
                self.assertEqual([p["height"] for p in got["blocks"]], heights)
                self.assertEqual([p["runtime"] for p in got["blocks"]], versions)
                self.assertEqual(got["matching_heights"], heights if name == "upgrade" else heights[1:])
                self.assertEqual(got["storage_sources"], 1 if name == "upgrade" else 2)
                self.assertFalse(got["recordings_authenticated"])
                self.assertEqual(got["cli_origin"], "unknown")
                self.assertTrue(got["complete"])
                self.assertFalse(got["review"])
                for point in got["blocks"]:
                    f = point["fields"]
                    self.assertEqual(f["tempo"]["stored"], 360)
                    self.assertEqual(f[RATE]["effective"], 100)
                    self.assertEqual(f[RATE]["payload"], "0x9101")
                    self.assertEqual(f[RATE]["stored"], 100 if name == "sn3" else None)
                    self.assertEqual(f[RATE]["relation"], "same" if name == "sn3" else "absent")

    def test_no_cli_is_not_a_match(self):
        got = compare(*pair())
        self.assertEqual(got["cli_origin"], "not_supplied")
        self.assertEqual(got["matching_heights"], [])
        self.assertFalse(got["complete"])
        for value in got["cli"].values():
            self.assertEqual(value, {"value": None, "reported": False, "matching_heights": []})

    def test_partial_and_mismatch_are_distinct(self):
        t, r = pair()
        self.assertEqual(compare(t, r, report(True))["matching_heights"], [9650156])
        partial = compare(t, r, report()[:2])
        self.assertEqual(partial["matching_heights"], [9650156, 9650157])
        self.assertFalse(partial["complete"])
        self.assertEqual(compare(t, r, report(rate=101))["matching_heights"], [])

    def test_do_not_export_unrelated_input_fields(self):
        rows = report() + [{"hyperparameter": "other", "value": 1.25, "note": "PRIVATE"}]
        self.assertNotIn("PRIVATE", json.dumps(compare(*pair(), rows)))

    def test_cli_raw_types_and_duplicate_names(self):
        for invalid in [[], {}, [{"hyperparameter": "tempo"}], [{}], report(0), report(1),
                        report("false"), report(None), report(rate=True), report(rate=1.0),
                        report(tempo=-1), report(tempo=65536), report(tempo="360"),
                        report(rate=2**64), report() * 2, [{"hyperparameter": "other", "value": 0}],
                        [{"hyperparameter": "t.", "value": 1}] + report(), report() * 171]:
            with self.subTest(invalid=str(invalid)[:70]), self.assertRaises(ValueError):
                cli_values(invalid)

    def test_one_changed_stored_value_requires_review(self):
        t, r = pair("upgrade")
        t["responses"]["archive"][5][2][0]["changes"][1][1] = "0x6901"
        got = compare(t, r, report())
        self.assertTrue(got["review"])
        self.assertEqual(got["blocks"][0]["fields"]["tempo"]["relation"], "different")

    def test_consistent_v3_cannot_hide_disagreement_in_original_read(self):
        t, r = pair()
        old = t["observation"]["before"]["hash"]
        rows = [row for row in t["responses"]["archive"]
                if row[0] == "state_queryStorageAt" and row[1][1] == old]
        self.assertEqual(len(rows), 2)
        rows[0][2][0]["changes"][1][1] = "0x6901"
        with self.assertRaisesRegex(ValueError, "repeated storage"):
            compare(t, r)

    def test_unpinned_or_unknown_inputs_are_rejected(self):
        for which in ("gap", "version", "height", "runtime", "wrong_netuid", "wrong_hash",
                      "rpc", "disagree", "extra", "missing", "reverse", "empty", "swap"):
            t, r = pair("upgrade")
            a = t["responses"]["archive"]
            q = r["responses"]["onfinality"]
            if which == "gap":
                t["observation"]["range"][0] -= 1
                t["observation"]["archive_probes"][0]["height"] -= 1
                a[3][1][0] -= 1
            elif which == "version":
                a[7][2]["specVersion"] = 603
            elif which == "height":
                a[2][2]["number"] = "ffffffff"
            elif which == "runtime":
                q[0][1][0] = METHOD + "_v4"
            elif which == "wrong_netuid":
                q[0][1][1] = "0x2f00"
            elif which == "wrong_hash":
                q[0][1][2] = q[1][1][2]
            elif which == "rpc":
                q[0][0] = "state_getStorage"
            elif which == "disagree":
                q[0][2] += "00"
            elif which == "extra":
                r["extra"] = 1
            elif which == "missing":
                del r["responses"]["onfinality"]
            elif which == "reverse":
                q.reverse()
            elif which == "empty":
                q.clear()
            else:
                r = pair("sn46")[1]
            with self.subTest(which=which), self.assertRaises(ValueError):
                compare(t, r)

    def test_u64_and_safe_boundary(self):
        for n in (0, 63, 64, 16383, 16384, 2**30-1, 2**30, 2**32, 2**53-1, 2**53, 2**64-1):
            with self.subTest(n=n):
                t, r = pair("upgrade")
                for i in (5, 8):
                    t["responses"]["archive"][i][2][0]["changes"][2][1] = "0x" + n.to_bytes(8, "little").hex()
                for rec in r["responses"].values():
                    for entry in rec:
                        entry[2] = response([BASE[0], (RATE, 3, compact(n)), BASE[2]])
                got = compare(t, r, report(rate=n))
                self.assertEqual(got["cli"][RATE]["value"], str(n) if n >= 2**53 else n)
                self.assertEqual(got["matching_heights"], CASES["upgrade"][2])
                self.assertFalse(got["review"])


class Encoding(unittest.TestCase):
    def test_named_fields_may_be_reordered(self):
        extra = [("x", 4, compact(2**128-1)), ("y", 6, bytes(8)), ("z", 7, bytes(16)),
                 ("count", 2, compact(65537)), ("balance", 5, compact(2**64-1))]
        self.assertEqual(unpack(response(extra + BASE[::-1])), unpack(response(BASE)))

    def test_invalid_typed_response(self):
        raw = response(BASE)
        for bad in [raw + "00", raw[:-2], raw[:-1], "0x00", "0x0100", "0x0104", "",
                    response(BASE * 2), response(BASE[:2]), response([("tempo", 3, compact(360))] + BASE[1:]),
                    response(BASE[:2] + [(FLAG, 0, b"\x02")]), response(BASE + [("x", 8, b"\x00")]),
                    response(BASE + [("bad.name", 0, b"\x00")]), response(BASE + [("x", 6, bytes(7))]),
                    response([("tempo", 1, compact(65536))] + BASE[1:]),
                    response([("tempo", 1, b"\x05\x00")] + BASE[1:]), "0x" + "aa"*65537]:
            with self.subTest(prefix=bad[:24]), self.assertRaises(ValueError):
                unpack(bad)

    def test_compact_must_use_minimum_size(self):
        for hexstr in ("0100", "06000000", "0300000000", "070000004000", "17000000000000000001"):
            with self.subTest(hexstr=hexstr), self.assertRaises(ValueError):
                Reader("0x" + hexstr).compact(64)

    def test_file_boundaries_and_duplicate_json_keys(self):
        with tempfile.TemporaryDirectory() as folder:
            f = Path(folder) / "x.json"
            for raw in (b'{"tempo":1,"t\\u0065mpo":2}', b'\xff', b'[NaN]', b'[1e500]',
                        b'[1.5]', b'[1,]', b'['*25+b'0'+b']'*25, b" "*1048577, b"1"*42):
                f.write_bytes(raw)
                with self.subTest(raw=raw[:30]), self.assertRaises(ValueError):
                    read_json(f)
            f.write_bytes(b'\xef\xbb\xbf[0.75,{"raw":false}]')
            self.assertEqual(read_json(f, cli=True), [0.75, {"raw": False}])


class CaptureAndCommands(unittest.TestCase):
    def test_mock_capture_verifies_both_parents(self):
        for key in CASES:
            t, r, rpc, pending = mock_pair(key)
            self.assertEqual(capture(t, rpc), r)
            self.assertEqual(pending, [])

    def test_mock_capture_must_stop_on_bad_network_block_version_parent_or_bytes(self):
        for failure in ["genesis", "head", "hash", "version", "parent", "bytes"]:
            def change(op, args, value):
                if failure == "genesis" and args == [0]:
                    return "0x" + "1" * 64
                if failure == "head" and op == "chain_getHeader" and "parentHash" not in value:
                    return {"number": "0x1"}
                if failure == "hash" and op == "chain_getBlockHash" and args != [0]:
                    return "0x" + "0" * 64
                if failure == "version" and op == "state_getRuntimeVersion":
                    return {**value, "specVersion": 603}
                if failure == "parent" and op == "chain_getHeader" and "parentHash" in value:
                    return {**value, "parentHash": "0x" + "0"*64}
                if failure == "bytes" and op == "state_call":
                    return "0x00"
                return value
            t, _, rpc, _ = mock_pair(change=change)
            with self.subTest(failure=failure), self.assertRaises(ValueError):
                capture(t, rpc)

    def test_demo_is_labeled_and_shows_an_ambiguous_pair(self):
        for key, (stem, _, heights, _) in CASES.items():
            for i, side in enumerate(("earlier", "later")):
                with self.subTest(key=key, side=side):
                    args = ["compare", str(DOC / (stem + ".json")),
                            str(DOC / "btcli" / (key + "-runtime.json")), "--simulate", side]
                    output = io.StringIO()
                    with contextlib.redirect_stdout(output):
                        self.assertEqual(main(args), 0)
                    data = json.loads(output.getvalue())
                    self.assertEqual(data["cli_origin"], "simulated")
                    self.assertFalse(data["recordings_authenticated"])
                    self.assertEqual(data["matching_heights"], heights if key == "upgrade" else [heights[i]])
                    self.assertTrue(data["complete"])

    def test_demo_cannot_override_a_local_report(self):
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as exc:
            main(["compare", "a", "b", "--cli", "local.json", "--simulate", "later"])
        self.assertEqual(exc.exception.code, 2)
        with self.assertRaises(ValueError):
            simulate(*pair(), "middle")

    def test_demo_keeps_u64_and_review_state(self):
        t, r = pair("upgrade")
        value = 2**64 - 1
        for peer in r["responses"].values():
            for row in peer:
                row[2] = response([BASE[0], (RATE, 3, compact(value)), BASE[2]])
        t["responses"]["archive"][8][2][0]["changes"][2][1] = "0x0100000000000000"
        got = simulate(t, r, "later")
        self.assertTrue(got["review"])
        self.assertEqual(got["cli"][RATE]["value"], str(value))
        self.assertEqual(got["cli_origin"], "simulated")

    def test_cli_return_codes(self):
        with tempfile.TemporaryDirectory() as folder:
            a, b = [Path(folder) / n for n in ["t.json", "array.json"]]
            t, _ = pair("upgrade")
            args = ["compare", str(a), str(DOC / "btcli" / "upgrade-runtime.json"), "--cli", str(b)]
            for code, raw in [(0, json.dumps(report())), (2, "null"), (2, '["private"]'),
                              (2, "[1e309]"), (2, json.dumps(report(0))), (1, json.dumps(report()))]:
                if code == 1:
                    t["responses"]["archive"][5][2][0]["changes"][1][1] = "0x6901"
                a.write_text(json.dumps(t), encoding="utf8")
                b.write_text(raw, encoding="utf8")
                out, err = io.StringIO(), io.StringIO()
                with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                    actual = main(args)
                self.assertEqual(actual, code, err.getvalue())
                if code == 2:
                    self.assertEqual(out.getvalue(), "")
                    self.assertNotIn("private", err.getvalue())
                else:
                    self.assertEqual(json.loads(out.getvalue())["review"], bool(code))


class NewCliTests(unittest.TestCase):
    def setUp(self):
        self.values = {"tempo": 360, RATE: 100, FLAG: False}
        self.one = {"netuid": 46, "name": "tempo", "value": 360, "kind": "blocks",
                    "doc": "LOCAL-PRIVATE", "normalized": None, "owner_settable": True}

    def test_raw_listing_and_legacy_rows_have_identical_reports(self):
        raw = {**self.values, "burn_increase_mult": 23242897532874035200, "another_setting": -71}
        for key in CASES:
            with self.subTest(key=key):
                self.assertEqual(compare(*pair(key), raw), compare(*pair(key), report()))

    def test_netuid_is_a_constraint_not_proof(self):
        got = compare(*pair(), self.one)
        self.assertEqual(got["reported_netuid"], 46)
        self.assertEqual(got["matching_heights"], [9650156, 9650157])
        self.assertFalse(got["complete"])
        self.assertFalse(got["recordings_authenticated"])
        self.assertEqual(got["cli_origin"], "unknown")
        self.assertNotIn("LOCAL-PRIVATE", json.dumps(got))
        with self.assertRaisesRegex(ValueError, "different subnets"):
            compare(*pair("sn3"), self.one)

    def test_only_whitelisted_raw_values_count(self):
        self.assertEqual(cli_values({**self.one, "normalized": 9.99}), {"tempo": 360})
        self.assertEqual(cli_values({"tempo": 360}), {"tempo": 360})
        self.assertEqual(cli_values({**self.one, "name": FLAG, "value": False}), {FLAG: False})
        self.assertEqual(cli_values({**self.one, "name": RATE, "value": 0}), {RATE: 0})

    def test_lossless_boundaries_and_zero_subnet(self):
        for rate in [0, 2**53-1, 2**53, 2**64-1]:
            got = compare(*pair(), {RATE: rate})["cli"][RATE]["value"]
            self.assertEqual(got, rate if rate < 2**53 else str(rate))
        for n in [0, 65535]:
            self.assertEqual(cli_values({**self.one, "netuid": n}, expected_netuid=n), {"tempo": 360})
        with self.assertRaisesRegex(ValueError, "different subnets"):
            cli_values(self.one, expected_netuid=0)

    def test_ambiguous_and_out_of_range_shapes(self):
        bad = [True, None, "{}", {"tempo": False}, {RATE: 2**64}, {FLAG: 0}, {"tempo": 1.0},
               {"tempo": -1}, {"tempo": 65536}, {"tempo": {"value": 360}}, {"tempo": 360, "x": None},
               {"tempo": 360, "netuid": 46}, {"tempo": 360, "block": 2}, {"tempo": 360, "value": 1},
               {"netuid": 46, "name": "tempo"}, {**self.one, "tempo": 360}, {**self.one, "block": 5},
               {**self.one, "name": "unknown"}, [{"netuid": 46, "hyperparameter": "tempo", "value": 360}],
               {"tempo": 360, **{"x"+str(i): 1 for i in range(512)}}]
        bad.extend({**self.one, "netuid": n} for n in [-1, 65536, 46.0, True, "46", None])
        for obj in bad:
            with self.subTest(sample=str(obj)[:70]), self.assertRaises(ValueError):
                cli_values(obj)

    def test_reject_duplicate_even_if_escaped(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "report.json"
            path.write_text(r'{"tempo":360,"tem\u0070o":360}', encoding="utf8")
            with self.assertRaises(ValueError):
                read_json(path, cli=True)

    def test_cli_mismatch_exits_two_without_leaking_text(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "one.json"
            path.write_text(json.dumps(self.one), encoding="utf-8-sig")
            out, err = io.StringIO(), io.StringIO()
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                code = main(["compare", str(DOC/"sn3-ticket.json"), str(DOC/"btcli/sn3-runtime.json"),
                             "--cli", str(path)])
            self.assertEqual((code, out.getvalue()), (2, ""))
            self.assertIn("different subnets", err.getvalue())
            self.assertNotIn("LOCAL-PRIVATE", err.getvalue())
