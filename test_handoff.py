"""Independent offline checks for capture, transfer and recheck."""
import contextlib
import copy
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import checkpoint as cp
import handoff as h
import runtime_view as rv
import ticket as tk

DOCS = Path(__file__).resolve().parent / "docs"
SAMPLE = rv.read_json(DOCS / "handoff-height.json")
PINNED = rv.read_json(DOCS / "handoff-original.json")
TICKET = json.loads(SAMPLE["attachments"]["ticket"])
RUNTIME = json.loads(SAMPLE["attachments"]["runtime"])
PARENT, CHILD = TICKET["observation"]["archive_probes"]
END = CHILD["height"]
HASH = CHILD["hash"]
OLD = PARENT["hash"]
DETAIL = {"netuid": 46, "name": "tempo", "value": 360}


class Archives:
    """RPC fixture with a closed list of permitted calls. No network fallback."""
    def __init__(self, mutate=None):
        self.mutate = mutate
        self.calls = []
        self.data = {}
        for method, args, raw in TICKET["responses"]["archive"]:
            self.data[method, tk.canonical(args)] = raw
        for method, args, raw in RUNTIME["responses"]["archive"]:
            self.data[method, tk.canonical(args)] = raw
        self.data["chain_getHeader", tk.canonical([OLD])] = {"number": hex(END-1)}
        self.data["chain_getHeader", tk.canonical([HASH])] = {"number": hex(END), "parentHash": OLD}
        self.data["chain_getFinalizedHead", "[]"] = HASH

    def __call__(self, service, method, params):
        if service not in tk.SERVICES:
            raise AssertionError(service)
        key = method, tk.canonical(params)
        if key not in self.data:
            raise AssertionError("Unexpected lookup")
        self.calls.append((service, *key))
        response = copy.deepcopy(self.data[key])
        if self.mutate is not None and service == "onfinality":
            return self.mutate(method, params, response)
        return response


def with_report(value, case=SAMPLE):
    return dict(case, report=tk.canonical(value))


def invoke(*args):
    stdout, stderr = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
        status = h.main([str(a) for a in args])
    return status, json.loads((stderr if status == 2 else stdout).getvalue())


class HandoffTests(unittest.TestCase):
    def test_stored_sources_are_not_live_checks(self):
        with patch("checkpoint.urlopen", side_effect=AssertionError("offline")):
            for case, status, hits in ((SAMPLE, "missing", [END-1, END]), (PINNED, "consistent", [END])):
                r = h.summary(case)
                self.assertEqual(r["report_status"], status)
                self.assertEqual(r["matching_heights"], hits)
                self.assertEqual((r["recorded_storage_sources"], r["recorded_runtime_sources"]), (1, 2))
                self.assertFalse(r["recorded_parent_link"])
                self.assertFalse(r["recordings_authenticated"] or r["report_origin_verified"])
                self.assertNotIn("fresh_pair_agrees", r)
                self.assertNotIn("archive_reads", r)

    def test_capture_all_reference_modes_and_fresh_read_counts(self):
        for args in ({"height": END}, {}, {"original": HASH}, {"original": "0x"+HASH[2:].upper()}):
            with self.subTest(args=args):
                rpc = Archives()
                c, r = h.capture(46, h.EXAMPLE, simulated=True, rpc=rpc, **args)
                self.assertEqual(c["context"], PINNED["context"] if "original" in args else h.EMPTY)
                self.assertEqual(r["matching_heights"], [END] if "original" in args else [END-1, END])
                self.assertTrue(r["fresh_pair_agrees"] and r["fresh_parent_link"])
                self.assertEqual(r["fresh_storage_sources"], 2)
                self.assertEqual(len(set(rpc.calls)), len(rpc.calls))
                self.assertEqual(sum(r["archive_reads"].values()), len(rpc.calls))
                self.assertTrue(all(0 < n <= 13 for n in r["archive_reads"].values()))
                self.assertEqual(h.summary(h.decode(h.encode(c).decode())), h.summary(c))
                before = len(rpc.calls)
                self.assertEqual(h.recheck(c, rpc), r)
                self.assertEqual(len(rpc.calls), before * 2)

    def test_mismatched_report_not_used_to_infer_origin(self):
        different = dict(DETAIL, netuid=3)
        with self.assertRaises(rv.SubnetMismatch):
            h.capture(46, different, height=END, rpc=unreachable)
        self.assertEqual(h.summary(with_report(different))["report_status"], "none")
        self.assertEqual(h.summary(with_report(different, PINNED))["report_status"], "conflict")
        r = h.summary(with_report(DETAIL, PINNED))
        self.assertEqual(r["report_status"], "partial")
        self.assertFalse(r["complete"])
        self.assertEqual(r["matching_heights"], [END])

    def test_context_never_overrides_an_observation(self):
        for updates, expected in [({"network": "Other"}, "network"), ({"hash": "0x"+"1"*64}, "none"),
                                  ({"hash": "0x"+HASH[2:].upper()}, "consistent"), ({"subnet": "3"}, "none"),
                                  ({"network": ""}, "missing")]:
            r = h.summary(dict(PINNED, context=dict(PINNED["context"], **updates)))
            self.assertEqual(r["report_status"], expected)
        r = h.recheck(with_report({"tempo": 4}), rpc=Archives())
        self.assertTrue(r["fresh_pair_agrees"])
        self.assertEqual(r["report_status"], "none")
        self.assertEqual(r["matching_heights"], [])

    def test_supported_values_only_and_never_sent_to_rpc(self):
        rpc = Archives()
        note = "unrelated-operator-note-8232"
        doc = [{"hyperparameter": "tempo", "value": 45555, "doc": note, "normalized_value": 0.1},
               {"hyperparameter": "rho", "value": 42424, "doc": note}]
        c, result = h.capture(46, doc, height=END, rpc=rpc)
        self.assertEqual(json.loads(c["report"]), {"tempo": 45555})
        self.assertNotIn(note, str(c))
        self.assertNotIn("42424", c["report"])
        self.assertNotIn(note, str(result))
        self.assertNotIn(note, str(rpc.calls))
        normal = Archives()
        h.capture(46, h.EXAMPLE, height=END, rpc=normal)
        self.assertEqual(rpc.calls, normal.calls)
        h.recheck(c, rpc=rpc)
        self.assertNotIn(note, str(rpc.calls))

    def test_unknown_storage_metadata_cannot_enter_the_case(self):
        rpc = Archives()
        for (method, _), data in rpc.data.items():
            if method == "state_queryStorageAt":
                data[0]["extra"] = "private note"
            if method == "chain_getHeader":
                data["extra"] = "private note"
        c, _ = h.capture(46, dict(DETAIL, doc="private note"), height=END, rpc=rpc)
        self.assertNotIn("private note", str(c))
        self.assertEqual(json.loads(c["report"]), DETAIL)

    def test_bad_inputs_fail_before_capture(self):
        for n in (-1, True, "46", 65536):
            with self.assertRaises(ValueError):
                h.capture(n, h.EXAMPLE, rpc=unreachable)
        for kw in ({"height": True}, {"height": 0}, {"height": 2**53}, {"height": END, "original": HASH},
                   {"original": "0x99"}, {"original": ""}, {"original": 1}, {"original": HASH+"\n"},
                   {"simulated": "true"}):
            with self.assertRaises(ValueError):
                h.capture(46, h.EXAMPLE, rpc=unreachable, **kw)
        for doc in (None, {}, {"tempo": 1.0}, {"weights_rate_limit": 2**64}, {"network": "test", "tempo": 20}):
            with self.assertRaises(ValueError):
                h.capture(46, doc, height=END, rpc=unreachable)

    def test_each_critical_lookup_must_agree(self):
        def flip_storage(v):
            for entry in v[0]["changes"]:
                if cp.storage_keys(46)[entry[0]] == "Tempo":
                    entry[1] = "0x6901"
            return v

        def break_call(key, p, result):
            if key == "state_call":
                raise TimeoutError("offline")
            return result
        mutations = [
            lambda m,p,x: "0x"+"f"*64 if m=="chain_getBlockHash" and p==[0] else x,
            lambda m,p,x: OLD if m=="chain_getFinalizedHead" else x,
            lambda m,p,x: HASH if m=="chain_getBlockHash" and p==[END-1] else x,
            lambda m,p,x: dict(x, number="0xBAD") if m=="chain_getHeader" and p==[OLD] else x,
            lambda m,p,x: dict(x, parentHash=HASH) if m=="chain_getHeader" and p==[HASH] else x,
            lambda m,p,x: dict(x, specVersion=600) if m=="state_getRuntimeVersion" else x,
            lambda m,p,x: flip_storage(x) if m=="state_queryStorageAt" else x,
            lambda m,p,x: x+"aa" if m=="state_call" else x,
            lambda m,p,x: None if m=="chain_getHeader" else x,
            break_call,
        ]
        for pos, mutate in enumerate(mutations):
            with self.subTest(pos=pos):
                with self.assertRaises((ValueError, OSError)):
                    h.recheck(PINNED, rpc=Archives(mutate))
                with self.assertRaises((ValueError, OSError)):
                    h.capture(46, h.EXAMPLE, height=END, rpc=Archives(mutate))

    def test_original_reference_requires_both_heights_and_hash(self):
        for change in (
                lambda m,p,x: dict(x,number=hex(END-2)) if m=="chain_getHeader" and p==[HASH] else x,
                lambda m,p,x: OLD if m=="chain_getBlockHash" and p==[END] else x):
            with self.assertRaises(h.Disagreement):
                h.capture(46, h.EXAMPLE, original=HASH, rpc=Archives(change))

    def test_duplicate_keys_depth_size_and_numeric_limits(self):
        for val in ('{"a":0,"\u005cu0061":1}', '{"v":Infinity}', '{"a":0.0}', '{"z":'+('1'*21)+'}',
                    '['*25+'0'+']'*25, '"'+('é'*(tk.LIMIT//2))+'"', " "*tk.LIMIT+"1", ""):
            with self.assertRaises(ValueError, msg=val[:28]):
                h.decode(val)
        self.assertEqual(h.decode(" "*(tk.LIMIT-1)+"1"), 1)
        self.assertEqual(h.decode('\ufeff{"x":1}'), {"x": 1})
        self.assertEqual(h.decode('{"x":0.1}', cli=True), {"x": 0.1})

    def test_edited_fields_and_embedded_json_rejected_offline(self):
        t = copy.deepcopy(TICKET)
        t["observation"]["range"][1] += 1
        v = copy.deepcopy(RUNTIME)
        v["responses"]["onfinality"][0][2] += "11"
        tests = [dict(SAMPLE, status="consistent"), dict(SAMPLE, simulated=1),
                 dict(SAMPLE, attachments=None), dict(SAMPLE, context=dict(h.EMPTY, subnet="046")),
                 dict(SAMPLE, context=dict(h.EMPTY, hash="not-a-block")), dict(SAMPLE, format="unknown")]
        for n in ("null", "[]", '{"tempo":3,"tempo":360}', '{"tempo":true}', "null", "1e999"):
            tests.append(dict(SAMPLE, report=n))
        for key, text in (("ticket", tk.canonical(t)), ("runtime", tk.canonical(v)),
                          ("ticket",'{"a":1,"a":2}'), ("runtime", "null")):
            tests.append(dict(SAMPLE, attachments=dict(SAMPLE["attachments"], **{key:text})))
        for i, c in enumerate(tests):
            with self.subTest(i=i), self.assertRaises(h.ERRORS):
                h.recheck(c, rpc=unreachable)

    def test_cli_refuses_overwrite_and_redacts_errors(self):
        with TemporaryDirectory() as temp, patch("checkpoint.urlopen", side_effect=AssertionError("network")):
            file = Path(temp)/"case.json"
            file.write_text("private text")
            status, err = invoke("capture", "46", "--example", "--latest", "-o", file)
            self.assertEqual(status, 2)
            self.assertEqual(file.read_text(), "private text")
            self.assertIn("never replaced", err["detail"])
            for body in (b"private text", b"\xfe\xff", b" "*(tk.LIMIT+1)):
                file.write_bytes(body)
                status, err = invoke("inspect", file)
                self.assertEqual(status, 2)
                self.assertNotIn(temp, str(err))
                self.assertNotIn("private text", str(err))
            file.write_bytes(h.encode(PINNED))
            self.assertEqual(invoke("inspect", file)[0], 0)
            file.write_bytes(h.encode(with_report({"tempo": 10})))
            self.assertEqual(invoke("inspect", file)[0], 1)

    def test_source_and_output_race_never_replaces_another_file(self):
        with TemporaryDirectory() as temp:
            output = Path(temp)/"case.json"
            def other_writer(*a, **kw):
                output.write_bytes(b"other user")
                return SAMPLE, {}
            with patch("handoff.capture", side_effect=other_writer):
                self.assertEqual(invoke("capture", "46", "--example", "--latest", "-o", output)[0], 2)
            self.assertEqual(output.read_bytes(), b"other user")


def unreachable(*args):
    raise AssertionError("Invalid input triggered an RPC")


if __name__ == "__main__":
    unittest.main()
