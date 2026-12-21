"""Compare the explicitly stored settings in two saved Finney receipts offline."""
import argparse
import json
import sys
from pathlib import Path

from checkpoint import FINNEY, FINNEY_PROVIDERS, MAPS, VERIFIED_RUNTIMES, block_hash, decode, storage_keys


def checked_snapshot(report):
    if report["status"] != "agreed" or report["expected_genesis"] != FINNEY:
        raise ValueError("Use a receipt with agreement on Finney")
    netuid, height = report["netuid"], report["height"]
    if type(netuid) is not int or not 0 <= netuid <= 65535 or type(height) is not int or height < 0:
        raise ValueError("Invalid netuid or block height")
    hashes = report["hashes"]
    if len(hashes) != 2 or block_hash(hashes[0]) != block_hash(hashes[1]):
        raise ValueError("Peer block hashes disagree")
    peers = report["peers"]
    providers = {FINNEY_PROVIDERS.get(peer["endpoint"]) for peer in peers}
    if len(peers) != 2 or providers != {"opentensor", "onfinality"}:
        raise ValueError("Expected an Opentensor service and OnFinality")
    if peers[0]["state"]["runtime"] != peers[1]["state"]["runtime"]:
        raise ValueError("Peer runtime observations disagree")
    keys = storage_keys(netuid)
    observations = []
    for peer in peers:
        head = peer["finalized_height"]
        head_hash = block_hash(peer["finalized_hash"])
        if peer["genesis"] != FINNEY or type(head) is not int or head < height:
            raise ValueError("Receipt is not pinned to a finalized Finney height")
        if (height == head) != (hashes[0] == head_hash):
            raise ValueError("Finalized head is inconsistent with the pinned block")
        state = peer["state"]
        runtime = state["runtime"]
        if (runtime not in VERIFIED_RUNTIMES or type(runtime[1]) is not int
                or set(state["raw"]) != set(keys)):
            raise ValueError("Unexpected runtime or storage keys")
        values = {name: decode(name, state["raw"][key]) for key, name in keys.items()}
        if json.dumps(values, sort_keys=True) != json.dumps(state["values"], sort_keys=True):
            raise ValueError("Decoded values do not match the raw storage")
        if values["NetworksAdded"] is not True:
            raise ValueError("Subnet existence was not confirmed")
        observations.append(values)
    if observations[0] != observations[1]:
        raise ValueError("Peer storage observations disagree")
    return netuid, height, hashes[0], observations[0]


def diff(before, after):
    old_net, start, old_hash, old = checked_snapshot(before)
    new_net, end, new_hash, new = checked_snapshot(after)
    if old_net != new_net or end < start:
        raise ValueError("Use the same subnet in chronological order")
    if (start == end) != (old_hash == new_hash) or (start == end and old != new):
        raise ValueError("Inconsistent observations of the same block or height")
    if start == end and before["peers"][0]["state"]["runtime"] != after["peers"][0]["state"]["runtime"]:
        raise ValueError("Different runtime versions at the same block")
    changes = {
        name: {"before": old[name], "after": new[name]}
        for name in MAPS if old[name] != new[name]
    }
    return {"netuid": old_net, "from_height": start, "from_hash": old_hash,
            "to_height": end, "to_hash": new_hash, "changes": changes}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    args = parser.parse_args()
    try:
        report = diff(json.loads(args.before.read_bytes()), json.loads(args.after.read_bytes()))
    except (ValueError, TypeError, KeyError, OSError, IndexError) as error:
        print(f"Cannot compare receipts: {error}", file=sys.stderr)
        return 2
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
