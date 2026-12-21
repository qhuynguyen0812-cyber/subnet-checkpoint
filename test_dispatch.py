"""Offline dispatch checks built from the recorded event shapes."""
import json
from pathlib import Path
from unittest import TestCase

from ticket import replay_pinned
from verify_sn46_call import match_change


def event(module, name, data, position=0):
    return dict(phase="ApplyExtrinsic", extrinsic_idx=position, module_id=module,
                event_id=name, attributes=data)


class DispatchTests(TestCase):
    def setUp(self):
        self.inner = dict(call_module="AdminUtils", call_function="sudo_set_commit_reveal_weights_enabled",
                          call_args=[dict(name="netuid", value=120), dict(name="enabled", value=False)])
        self.outer = dict(call_module="Proxy", call_function="proxy",
                          call_args=[dict(name="real", value="test"), dict(name="force_proxy_type", value="Owner"),
                                     dict(name="call", value=self.inner)])
        self.events = [event("SubtensorModule", "CommitRevealEnabled", (120, False)),
                       event("Proxy", "ProxyExecuted", {"result": {"Ok": ()}}),
                       event("System", "ExtrinsicSuccess", {})]

    def verify(self):
        return match_change(self.events, ["0x00"], 120, lambda _: self.outer)

    def test_replay_new_range(self):
        data = (Path(__file__).parent / "docs" / "sn120-ticket.json").read_bytes()
        result, versions = replay_pinned(json.loads(data))
        self.assertEqual([result[k]["height"] for k in ["before", "after"]], [9715468, 9715469])
        self.assertEqual(len(result["archive_probes"]), 17)
        self.assertEqual({version[1] for version in versions.values()}, {502, 507})

    def test_unspecified_proxy_type_is_preserved(self):
        self.outer["call_args"][1]["value"] = None
        self.assertEqual(self.verify()["proxy"], dict(method="Proxy.proxy", type=None, event_index=1, result="Ok"))
        self.events[1]["attributes"] = {"result": {"Err": "denied"}}
        with self.assertRaises(ValueError):
            self.verify()

    def test_missing_type_argument_is_not_an_explicit_none(self):
        del self.outer["call_args"][1]
        with self.assertRaises(ValueError):
            self.verify()

    def test_inner_dispatch_success(self):
        result = self.verify()
        self.assertEqual(result["proxy"], dict(method="Proxy.proxy", type="Owner", event_index=1, result="Ok"))
        self.assertEqual(result["success_event_index"], 2)

    def test_direct_call(self):
        self.outer = self.inner
        with self.assertRaises(ValueError):
            self.verify()
        del self.events[1]
        self.assertNotIn("proxy", self.verify())

    def test_failed_inner_despite_outer_success(self):
        self.events[1]["attributes"] = {"result": {"Err": "denied"}}
        with self.assertRaises(ValueError):
            self.verify()

    def test_wrong_position_or_missing_proxy(self):
        self.events[1]["extrinsic_idx"] = 1
        with self.assertRaises(ValueError):
            self.verify()
        del self.events[1]
        with self.assertRaises(ValueError):
            self.verify()

    def test_reordered_or_duplicate_proxy(self):
        self.events.reverse()
        with self.assertRaises(ValueError):
            self.verify()
        self.events.reverse()
        self.events.insert(2, self.events[1])
        with self.assertRaises(ValueError):
            self.verify()

    def test_wrong_dispatch_layer(self):
        self.outer["call_args"][1]["value"] = "Any"
        with self.assertRaises(ValueError):
            self.verify()
        self.outer["call_args"][1]["value"] = "Owner"
        self.inner["call_args"][0]["value"] = 46
        with self.assertRaises(ValueError):
            self.verify()

    def test_duplicate_argument_or_failed_outer(self):
        self.inner["call_args"].append(self.inner["call_args"][1])
        with self.assertRaises(ValueError):
            self.verify()
        self.inner["call_args"].pop()
        self.events[-1]["event_id"] = "ExtrinsicFailed"
        with self.assertRaises(ValueError):
            self.verify()
