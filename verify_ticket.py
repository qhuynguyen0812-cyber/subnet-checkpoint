"""Compare a replayed pair of adjacent settings with fresh reads at its exact two blocks."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
from pathlib import Path
import sys

from checkpoint import FINNEY, block_hash, call, identify, read_state, storage_keys
from ticket import LIMIT, SERVICES, replay_pinned, unique_object


ERRORS = (ValueError, KeyError, TypeError, OSError, AttributeError, IndexError,
          OverflowError, RecursionError)
CODES = {"confirmed": 0, "conflict": 1, "incomplete": 2, "invalid": 2, "no_boundary": 2}


def verify(ticket, rpc=call, *, adjacent=False):
    # Reject any broken recording before using even a block height from it.
    saved, versions = replay_pinned(ticket)
    info = {"netuid": saved["netuid"], "field": saved["field"], "range": saved["range"]}
    if saved["status"] == "located":
        parent, child = saved["before"], saved["after"]
    elif adjacent is True and saved["range"][1] - saved["range"][0] == 1:
        # A matching pair can confirm the two stored readings but never a flip.
        parent, child = saved["archive_probes"]
        info["relation"] = "equal_adjacent"
    else:
        return dict(info, status="no_boundary", peers={})
    keys = storage_keys(saved["netuid"])
    target = next(k for k, name in keys.items() if name == saved["field"])
    info.update(before=parent, after=child)

    def probe(service):
        # Destinations come exclusively from this program. Send no file or metadata.
        out = {"requests": 0}

        def read(endpoint, method, params):
            out["requests"] += 1
            return rpc(endpoint, method, params)

        try:
            peer = identify(service, read)
            if peer["genesis"] != FINNEY:
                return dict(out, status="incomplete", reason="wrong_network")
            height = out["finalized_height"] = peer["finalized_height"]
            if height < child["height"]:
                return dict(out, status="incomplete", reason="behind")
            for side, expected in (("before", parent), ("after", child)):
                h = expected["height"]
                digest = (peer["finalized_hash"] if height == h else
                          block_hash(read(service, "chain_getBlockHash", [h])))
                out[side] = {"hash": digest}
                if digest != expected["hash"]:
                    return dict(out, status="conflict", side=side, reason="block_hash")
                if side == "after":
                    header = read(service, "chain_getHeader", [digest])
                    if int(header["number"], 16) != h:
                        return dict(out, status="incomplete", reason="invalid_header")
                    out["parent_hash"] = block_hash(header["parentHash"])
                    if out["parent_hash"] != parent["hash"]:
                        return dict(out, status="conflict", side=side, reason="parent_link")
                state = read_state(service, digest, keys, read)
                out[side].update(raw=state["raw"][target], runtime=state["runtime"])
                if state["runtime"] != versions[digest]:
                    return dict(out, status="conflict", side=side, reason="runtime_version",
                                expected_runtime=versions[digest])
                if state["values"]["NetworksAdded"] is not True:
                    return dict(out, status="conflict", side=side, reason="subnet_absent")
                if state["raw"][target] != expected["raw"]:
                    return dict(out, status="conflict", side=side, reason="stored_value")
            return dict(out, status="confirmed")
        except ERRORS as error:
            # Do not echo response bodies or local paths in a shareable report.
            return dict(out, status="incomplete", reason="rpc_or_decode",
                        error=type(error).__name__)

    with ThreadPoolExecutor(max_workers=2) as pool:
        peers = dict(zip(SERVICES, pool.map(probe, SERVICES)))
    outcomes = {peer["status"] for peer in peers.values()}
    status = "confirmed" if outcomes == {"confirmed"} else "incomplete"
    if "conflict" in outcomes:
        status = "conflict"
    return dict(info, status=status, peers=peers)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("recording", type=Path, help="Local ticket JSON, at most 1 MiB")
    parser.add_argument("--adjacent", action="store_true",
                        help="Also check matching values exactly one block apart")
    args = parser.parse_args()
    try:
        with args.recording.open("rb") as stream:
            data = stream.read(LIMIT + 1)
        if len(data) > LIMIT:
            raise ValueError("Oversize recording")
        report = verify(json.loads(data, object_pairs_hook=unique_object), adjacent=args.adjacent)
        if report["peers"]:
            report["checked_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    except ERRORS as error:
        report = {"status": "invalid", "error": type(error).__name__}
    print(json.dumps(report, indent=2, allow_nan=False))
    return CODES[report["status"]]


if __name__ == "__main__":
    sys.exit(main())
