"""Recheck each Finney peer independently at a receipt's original height."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import sys

from checkpoint import FINNEY, block_hash, call, identify, read_state, storage_keys
from diff_receipts import checked_snapshot


def recheck(receipt, rpc=call):
    netuid, height, expected_hash, expected = checked_snapshot(receipt)
    keys = storage_keys(netuid)

    def probe(saved_peer):
        endpoint = saved_peer["endpoint"]
        try:
            peer = identify(endpoint, rpc)
            if peer["genesis"] != FINNEY:
                return {"status": "different_network", "genesis": peer["genesis"]}
            if peer["finalized_height"] < height:
                return {"status": "behind", "finalized_height": peer["finalized_height"]}
            actual_hash = (peer["finalized_hash"] if peer["finalized_height"] == height else
                           block_hash(rpc(endpoint, "chain_getBlockHash", [height])))
            if actual_hash != expected_hash:
                return {"status": "different_block", "block": actual_hash}
            state = read_state(endpoint, actual_hash, keys, rpc)
            if state["runtime"] != saved_peer["state"]["runtime"]:
                return {"status": "different_runtime", "runtime": state["runtime"]}
            actual = state["values"]
            changes = {k: {"saved": v, "live": actual[k]} for k, v in expected.items() if actual[k] != v}
            return {"status": "different_storage", "changes": changes} if changes else {"status": "matches"}
        except (KeyError, TypeError, ValueError, OSError) as error:
            return {"status": "unavailable", "detail": str(error)}

    endpoints = [p["endpoint"] for p in receipt["peers"]]
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = dict(zip(endpoints, pool.map(probe, receipt["peers"])))
    return {"netuid": netuid, "height": height, "block": expected_hash, "peers": results}


def exit_code(report):
    statuses = {p["status"] for p in report["peers"].values()}
    if statuses.intersection({"different_block", "different_storage", "different_network", "different_runtime"}):
        return 1
    return 0 if statuses == {"matches"} else 2


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("receipt", type=Path)
    args = parser.parse_args()
    try:
        report = recheck(json.loads(args.receipt.read_bytes()))
    except (ValueError, TypeError, KeyError, IndexError, OSError) as error:
        print(f"Cannot recheck receipt: {error}", file=sys.stderr)
        return 2
    print(json.dumps(report, indent=2))
    return exit_code(report)


if __name__ == "__main__":
    sys.exit(main())
