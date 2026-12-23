"""Review real Finney layouts and test what a runtime change can and cannot show."""
import json
from pathlib import Path
from unittest import TestCase

from checkpoint import read_state, storage_keys
from test_locate_change import FIELD, chain_rpc, digest
from ticket import capture, render, replay, replay_pinned
from verify_ticket import verify


ROOT = Path(__file__).resolve().parent


def sample(filename):
    return json.loads((ROOT / "docs" / filename).read_bytes())


def upgraded(values, field=FIELD, versions=(509, 600)):
    read = chain_rpc(values, field)

    def rpc(endpoint, method, args):
        if method == "state_getRuntimeVersion":
            index = int(args[0], 16) - 10
            return {"specName": "node-subtensor", "specVersion": versions[index]}
        return read(endpoint, method, args)

    return rpc


class RuntimeTests(TestCase):
    def test_layout_audits_cover_the_same_four_keys_at_each_reviewed_height(self):
        for v, height in [(508, 9740508), (509, 9751551), (600, 9767012), (601, 9775392), (602, 9782791)]:
            rows = json.loads((ROOT / f"layout-{v}.json").read_bytes())
            self.assertEqual([r["netuid"] for r in rows], [1, 46, 120])
            self.assertEqual(len({r["block"] for r in rows}), 1)
            self.assertEqual(len({r["metadata_sha256"] for r in rows}), 1)
            for r in rows:
                with self.subTest(version=v, netuid=r["netuid"]):
                    self.assertEqual(r["services"], ["archive", "onfinality"])
                    self.assertEqual((r["height"], r["metadata_version"]), (height, 14))
                    self.assertEqual(r["key_layout"], "Identity(NetUid(u16))")
                    self.assertEqual(r["runtime"], ["node-subtensor", v])
                    keys = storage_keys(r["netuid"])
                    fields = r["fields"]
                    self.assertEqual(keys, {f["key"]: k for k, f in fields.items()})

                    def rpc(endpoint, method, args):
                        if method == "state_getRuntimeVersion":
                            self.assertEqual(args, [r["block"]])
                            return {"specName": r["runtime"][0], "specVersion": r["runtime"][1]}
                        self.assertEqual((method, args), ("state_queryStorageAt", [list(keys), r["block"]]))
                        changes = [[f["key"], f["raw"]] for f in fields.values()]
                        return [{"block": r["block"], "changes": changes[::-1]}]

                    result = read_state("archive", r["block"], keys, rpc)
                    self.assertEqual(result["runtime"], r["runtime"])
                    for name, spec in fields.items():
                        self.assertEqual(result["raw"][spec["key"]], spec["raw"])
                        self.assertIs(type(result["values"][name]), type(spec["decoded"]))
                        self.assertEqual(result["values"][name], spec["decoded"])

    def test_future_or_untyped_runtime_stops_before_storage(self):
        for v in [510, 599, 603, "600", "601", "602", 600.0, 601.0, 602.0, True, None]:
            def version_only(endpoint, method, args):
                self.assertEqual(method, "state_getRuntimeVersion")
                return {"specName": "node-subtensor", "specVersion": v}

            with self.subTest(version=v), self.assertRaisesRegex(ValueError, "unsupported runtime"):
                read_state("archive", digest(10), storage_keys(46), version_only)

    def test_an_upgrade_alone_cannot_explain_a_change(self):
        for pair in [(507, 508), (508, 509), (509, 600), (600, 601), (601, 602)]:
            rpc = upgraded(["0x01", "0x01"], versions=pair)
            ticket = capture(46, FIELD, 10, 11, rpc)
            observed, versions = replay_pinned(ticket)
            self.assertEqual(observed["status"], "equal_endpoints")
            self.assertEqual(tuple(versions[digest(i)][1] for i in (10, 11)), pair)
            self.assertEqual(ticket["responses"]["onfinality"], [])
            self.assertEqual(verify(ticket, rpc)["status"], "no_boundary")

    def test_missing_overrides_and_explicit_zero_are_distinct(self):
        for field, zero, value in [("Tempo", "0x0000", 0), ("WeightsSetRateLimit", "0x" + "00"*8, 0),
                                   (FIELD, "0x00", False)]:
            rpc = upgraded([None, zero], field)
            ticket = capture(46, field, 10, 11, rpc)
            result = replay(ticket)
            self.assertIsNone(result["before"]["value"])
            self.assertIs(type(result["after"]["value"]), type(value))
            self.assertEqual(result["after"]["value"], value)
            self.assertEqual(verify(ticket, rpc)["status"], "confirmed")

    def test_one_hash_cannot_describe_two_heights(self):
        base = upgraded(["0x01", "0x01"])

        def repeated(endpoint, method, args):
            if method == "chain_getBlockHash" and args == [11]:
                return digest(10)
            return base(endpoint, method, args)

        with self.assertRaisesRegex(ValueError, "different heights"):
            capture(46, FIELD, 10, 11, repeated)

    def test_three_versions_one_observed_boundary(self):
        ticket = sample("sn3-ticket.json")
        seen, versions = replay_pinned(ticket)
        self.assertEqual({v[1] for v in versions.values()}, {508, 509, 600})
        self.assertEqual((len(versions), len(seen["archive_probes"])), (17, 17))
        self.assertEqual(sum(map(len, ticket["responses"].values())), 80)
        saved = sample("sn3-live-check.json")
        event = sample("sn3-call.json")
        self.assertEqual((seen["netuid"], seen["range"]), (3, [9737440, 9766170]))
        self.assertEqual((seen["before"]["height"], seen["after"]["height"]), (9765289, 9765290))
        self.assertEqual(saved["status"], "confirmed")
        for name in ("before", "after"):
            self.assertEqual(saved[name], seen[name])
            self.assertEqual(versions[seen[name]["hash"]], ["node-subtensor", 600])
            for provider in ("archive", "onfinality"):
                peer = saved["peers"][provider]
                self.assertEqual(peer["status"], "confirmed")
                self.assertEqual(peer[name]["raw"], seen[name]["raw"])
                self.assertEqual(peer[name]["hash"], seen[name]["hash"])
                self.assertEqual(peer[name]["runtime"], versions[seen[name]["hash"]])
        self.assertEqual((event["block_hash"], event["parent_hash"]),
                         (seen["after"]["hash"], seen["before"]["hash"]))
        self.assertEqual(event["args"], {"netuid": 3, "enabled": False})
        self.assertEqual(event["proxy"], dict(method="Proxy.proxy", type=None, event_index=347, result="Ok"))
        self.assertEqual(render(ticket) + "\n", (ROOT / "docs/sn3-ticket.md").read_text(encoding="utf8"))

    def test_second_version_for_the_same_hash_is_inconsistent(self):
        ticket = sample("sn3-ticket.json")
        block = ticket["observation"]["after"]["hash"]
        row = next(r for r in ticket["responses"]["archive"]
                   if r[0] == "state_getRuntimeVersion" and r[1] == [block])
        row[2]["specVersion"] = 509
        with self.assertRaisesRegex(ValueError, "runtime"):
            replay(ticket)

    def test_fresh_version_conflict_is_distinct_from_unsupported(self):
        values = ["0x01", "0x00"]
        t = capture(46, FIELD, 10, 11, upgraded(values))
        for version, expected in [(508, "conflict"), (601, "conflict"), (602, "conflict"), (603, "incomplete")]:
            result = verify(t, upgraded(values, versions=(509, version)))
            self.assertEqual(result["status"], expected)
            self.assertEqual({p["status"] for p in result["peers"].values()}, {expected})
