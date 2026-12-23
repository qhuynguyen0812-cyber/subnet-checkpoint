"""Package a BTCLI report and two Finney readings for the offline desk.

The two destinations are fixed in checkpoint.py. Only capture and recheck make
read-only RPC calls. Neither sends the local report, file names or saved replies.
"""
import argparse
from collections import Counter
from functools import lru_cache
from http.client import HTTPException
import json
from pathlib import Path
import re
import sys

import checkpoint as cp
import runtime_view as rv
import ticket as tk

FORMAT = "subnet-checkpoint/context-1"
FIELD = "CommitRevealWeightsEnabled"
EXAMPLE = {"commit_reveal_weights_enabled": False, "weights_rate_limit": 100, "tempo": 360}
EMPTY = {"network": "", "subnet": "", "hash": ""}
ERRORS = (ValueError, KeyError, TypeError, OSError, AttributeError, IndexError,
          OverflowError, RuntimeError, HTTPException)
MAX_HEIGHT = (1 << 53) - 1


class Disagreement(ValueError):
    """A recorded reference or a result from the second archive conflicts."""


def check(ok, message):
    if not ok:
        raise ValueError(message)


def agree(ok, message):
    if not ok:
        raise Disagreement(message)


def sender_hash(value):
    """Accept the same hex letter case as the desk, never normalize RPC data."""
    check(type(value) is str and value.startswith("0x"), "Invalid sender hash")
    return cp.block_hash(value.lower())


def reduce_report(report, netuid):
    """Only persist supported raw values, and the subnet ID of a named detail."""
    values = rv.cli_values(report, expected_netuid=netuid)
    if type(report) is dict and "netuid" in report:
        name = report["name"]
        return {"netuid": netuid, "name": name, "value": values[name]}
    return values


def decode(text, *, cli=False):
    check(type(text) is str and 0 < len(text.encode("utf8")) <= tk.LIMIT, "Invalid attachment size")
    return rv.decode_json(text.removeprefix("\ufeff"), cli=cli)


def clean_ticket(ticket):
    """Preserve only fields used by replay, never auxiliary service metadata."""
    for queue in ticket["responses"].values():
        for row in queue:
            if row[0] == "state_queryStorageAt":
                group, = row[2]
                row[2] = [{"block": group["block"], "changes": group["changes"]}]
    return ticket


def unpack(case):
    check(type(case) is dict and set(case) == {"format", "simulated", "report", "context", "attachments"}
          and case["format"] == FORMAT and type(case["simulated"]) is bool, "Invalid case")
    context = case["context"]
    check(type(context) is dict and set(context) == set(EMPTY)
          and all(type(v) is str for v in context.values()), "Invalid sender context")
    check(context["network"] in ("", "Finney", "Other"), "Unknown network label")
    sid = context["subnet"]
    check(not sid or (re.fullmatch(r"0|[1-9][0-9]{0,4}", sid) and int(sid) < 65536), "Invalid subnet ID")
    if context["hash"]:
        sender_hash(context["hash"])
    files = case["attachments"]
    check(type(files) is dict and set(files) == {"ticket", "runtime"}, "A custom pair is required")
    ticket = decode(files["ticket"])
    runtime = decode(files["runtime"])
    report = decode(case["report"], cli=True)
    # Old desk exports can carry a detail for a different subnet. Never
    # compare its values with a different subnet or lose the original ID.
    rv.cli_values(report)
    try:
        result = rv.compare(ticket, runtime, report)
    except rv.SubnetMismatch:
        result = rv.compare(ticket, runtime)
        result["reported_netuid"] = report["netuid"]
    return ticket, runtime, result


def summary(case):
    """Replay locally. A valid recording can still disagree with the report."""
    _, _, result = unpack(case)
    ctx = case["context"]
    sid = str(result.get("reported_netuid", ctx["subnet"]))
    conflict = "reported_netuid" in result and ctx["subnet"] and ctx["subnet"] != sid
    matches = [p["height"] for p in result["blocks"]
               if p["height"] in result["matching_heights"]
               and (not sid or str(result["netuid"]) == sid)
               and (not ctx["hash"] or p["hash"] == ctx["hash"].lower())]
    missing = [k for k, value in (("network", ctx["network"]), ("subnet", sid),
                                  ("hash", ctx["hash"])) if not value]
    if conflict or ctx["network"] == "Other" or result["review"]:
        matches = []
    status = ("conflict" if conflict else "network" if ctx["network"] == "Other"
              else "review" if result["review"] else "none" if not matches
              else "missing" if missing else "ambiguous" if len(matches) > 1
              else "consistent" if result["complete"] else "partial")
    return {"report_status": status, "simulated": case["simulated"], "netuid": result["netuid"],
            "heights": [p["height"] for p in result["blocks"]], "matching_heights": matches,
            "missing_context": missing, "complete": result["complete"],
            "recorded_storage_sources": result["storage_sources"],
            "recorded_runtime_sources": len(tk.SERVICES),
            "recorded_parent_link": result["storage_sources"] == 2,
            "recordings_authenticated": False, "report_origin_verified": False}


class Session:
    """One operation, one bounded cache. A recheck always uses a new session."""
    def __init__(self, rpc):
        self.counts = Counter()

        @lru_cache(maxsize=96)
        def read(service, method, arguments):
            self.counts[service] += 1
            result = rpc(service, method, json.loads(arguments))
            if method == "chain_getHeader":
                check(type(result) is dict and type(result.get("number")) is str
                      and re.fullmatch(r"0x[0-9a-fA-F]+", result["number"])
                      and int(result["number"], 16) <= MAX_HEIGHT, "Invalid header number")
            return result
        self._read = read

    def __call__(self, service, method, params):
        check(service in tk.SERVICES, "Unsupported provider")
        return self._read(service, method, tk.canonical(params))

    def online_result(self, case):
        """Only a completed online confirmation may add fresh observations."""
        return dict(summary(case), archive_reads=dict(self.counts),
                    fresh_storage_sources=len(tk.SERVICES), fresh_parent_link=True,
                    fresh_pair_agrees=True)

    def height(self, at, original):
        if original:
            cp.block_hash(original)
            heights = [int(self(s, "chain_getHeader", [original])["number"], 16) for s in tk.SERVICES]
            agree(heights[0] == heights[1], "Original hash has conflicting heights")
            at = heights[0]
        elif at is None:
            peers = [cp.identify(s, self) for s in tk.SERVICES]
            check(all(p["genesis"] == cp.FINNEY for p in peers), "Unexpected network")
            at = min(p["finalized_height"] for p in peers)
        check(type(at) is int and 1 <= at <= MAX_HEIGHT, "A positive child height is required")
        return at

    def confirm(self, ticket, runtime=None):
        """Check every stored map, including absence, plus both full V3 calls."""
        netuid, pair = rv.pinned(ticket)
        keys = cp.storage_keys(netuid)
        for service in tk.SERVICES:
            peer = cp.identify(service, self)
            check(peer["genesis"] == cp.FINNEY and peer["finalized_height"] >= pair[1]["height"],
                  "Network or finality mismatch")
            for pos, point in enumerate(pair):
                h, block = point["height"], point["hash"]
                found = cp.block_hash(self(service, "chain_getBlockHash", [h]))
                agree(found == block, "Block hash mismatch")
                if h == peer["finalized_height"]:
                    agree(peer["finalized_hash"] == block, "Finalized head mismatch")
                header = self(service, "chain_getHeader", [block])
                agree(int(header["number"], 16) == h, "Block number mismatch")
                if pos == 1:
                    agree(cp.block_hash(header["parentHash"]) == pair[0]["hash"], "Parent mismatch")
                state = cp.read_state(service, block, keys, self)
                agree(state["runtime"] == ["node-subtensor", point["runtime"]], "Runtime mismatch")
                agree({name: state["raw"][key] for key, name in keys.items()} == point["storage"],
                      "Storage mismatch")
        fresh = rv.capture(ticket, self)
        if runtime is not None:
            agree(tk.canonical(fresh) == tk.canonical(runtime), "Runtime response changed")
        return fresh


def capture(netuid, report, *, height=None, original=None, simulated=False, rpc=cp.call):
    check(type(netuid) is int and 0 <= netuid < 65536, "Invalid subnet ID")
    check(original is None or (type(original) is str and original and height is None),
          "Choose one block reference")
    if original is not None:
        original = sender_hash(original)
    check(type(simulated) is bool, "Invalid simulation flag")
    reduced = reduce_report(report, netuid)
    session = Session(rpc)
    end = session.height(height, original)
    ticket = clean_ticket(tk.capture(netuid, FIELD, end - 1, end, session))
    if original:
        agree(ticket["observation"]["archive_probes"][1]["hash"] == original, "Original hash mismatch")
    runtime = session.confirm(ticket)
    ctx = ({"network": "Finney", "subnet": str(netuid), "hash": original}
           if original else EMPTY.copy())
    case = {"format": FORMAT, "simulated": simulated, "report": tk.canonical(reduced),
            "context": ctx, "attachments": {"ticket": tk.canonical(ticket), "runtime": tk.canonical(runtime)}}
    check(len(encode(case)) <= tk.LIMIT, "Combined case exceeds the browser limit")
    return case, session.online_result(case)


def encode(case):
    return (json.dumps(case, indent=2, allow_nan=False) + "\n").encode("utf8")


def recheck(case, rpc=cp.call):
    ticket, runtime, _ = unpack(case)
    session = Session(rpc)
    session.confirm(ticket, runtime)
    return session.online_result(case)


def arguments(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="mode", required=True)
    c = commands.add_parser("capture", help="Read two public archives and write one new case")
    c.add_argument("netuid", type=int, help="Finney subnet to examine")
    source = c.add_mutually_exclusive_group(required=True)
    source.add_argument("--report", type=Path, help="Raw BTCLI JSON, processed locally")
    source.add_argument("--example", action="store_true", help="Use three simulated values")
    where = c.add_mutually_exclusive_group(required=True)
    where.add_argument("--height", type=int, help="Reference height only, sender context unknown")
    where.add_argument("--latest", action="store_true", help="Newest shared finalized height as a reference")
    where.add_argument("--original-hash", help="Sender confirms Finney, this subnet and this exact block")
    c.add_argument("-o", "--out", required=True, type=Path, help="New .json file, never overwritten")
    for cmd, title in (("inspect", "Replay one self-contained case offline"),
                       ("recheck", "Ask two archives about the recorded blocks again")):
        commands.add_parser(cmd, help=title).add_argument("case", type=Path)
    return parser.parse_args(argv)


def main(argv=None):
    args = arguments(argv)
    try:
        if args.mode == "capture":
            check(args.out.suffix.lower() == ".json" and not args.out.exists()
                  and args.out.parent.is_dir(), "Choose an unused .json file")
            report = EXAMPLE if args.example else rv.read_json(args.report, cli=True)
            case, result = capture(args.netuid, report, height=args.height,
                                   original=args.original_hash, simulated=args.example)
            with args.out.open("xb") as stream:
                stream.write(encode(case))
        else:
            case = rv.read_json(args.case)
            result = summary(case) if args.mode == "inspect" else recheck(case)
    except ERRORS as error:
        # Do not put arbitrary service responses, file contents or paths into a support log.
        if isinstance(error, Disagreement):
            detail = str(error)
        elif isinstance(error, rv.SubnetMismatch):
            detail = "BTCLI named a different subnet. Verify the report and subnet ID."
        elif args.mode == "capture" and args.out.exists():
            detail = "Choose a new output file. Existing files are never replaced."
        elif args.mode == "inspect":
            detail = "Use a self-contained case with a valid ticket and runtime recording."
        else:
            detail = "Check the JSON, block reference, supported runtime and archive availability."
        print(json.dumps({"mode": args.mode, "error": type(error).__name__, "detail": detail}),
              file=sys.stderr)
        return 2
    print(json.dumps(dict(mode=args.mode, **result), indent=2))
    return 1 if result["report_status"] in {"network", "conflict", "none", "review"} else 0


if __name__ == "__main__":
    sys.exit(main())
