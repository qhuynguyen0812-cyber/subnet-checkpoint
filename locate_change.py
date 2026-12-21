"""Locate one parent-to-child change in a stored Finney subnet setting."""
import argparse
import json
import sys

from checkpoint import FINNEY, MAPS, block_hash, call, compare, identify, read_state, storage_keys


SETTINGS = tuple(name for name in MAPS if name != "NetworksAdded")


def locate(netuid, field, start, end, rpc=call):
    if not 0 <= netuid <= 65535 or field not in SETTINGS or not 0 <= start < end:
        raise ValueError("Choose a valid netuid, setting and increasing block range")
    archive = identify("archive", rpc)
    if archive["genesis"] != FINNEY or end > archive["finalized_height"]:
        raise ValueError("Search requires a finalized range on Finney")
    keys = storage_keys(netuid)
    key = next(k for k, name in keys.items() if name == field)
    probes = []
    versions = {}

    def sample(height):
        try:
            digest = block_hash(rpc("archive", "chain_getBlockHash", [height]))
            state = read_state("archive", digest, keys, rpc)
            if state["values"]["NetworksAdded"] is not True:
                raise ValueError("Subnet existence could not be confirmed")
        except (ValueError, OSError, TypeError, KeyError) as error:
            raise ValueError(f"Archive could not read block {height}: {error}") from error
        # Each search probe has a different height. A block cannot occur twice.
        if digest in versions:
            raise ValueError("Same block hash returned for different heights")
        versions[digest] = state["runtime"]
        observation = {"height": height, "hash": digest, "raw": state["raw"][key],
                       "value": state["values"][field]}
        probes.append(observation)
        return observation

    left, right = sample(start), sample(end)
    report = {"netuid": netuid, "field": field, "range": [start, end], "archive_probes": probes}
    if left["raw"] == right["raw"]:
        return dict(report, status="equal_endpoints")
    # Keep endpoints different. A sequence may change back any number of times.
    while right["height"] - left["height"] > 1:
        middle = sample((left["height"] + right["height"]) // 2)
        if middle["raw"] == left["raw"]:
            left = middle
        else:
            right = middle

    for observation in (left, right):
        height = observation["height"]
        receipt = compare("archive", "onfinality", netuid, rpc, height)
        if receipt["status"] != "agreed":
            raise ValueError(f"Independent check at block {height}: {receipt['status']}")
        state = receipt["peers"][0]["state"]
        if state["runtime"] != versions[observation["hash"]]:
            raise ValueError(f"Recorded runtime changed on replay at block {height}")
        if receipt["hashes"][0] != observation["hash"] or state["raw"][key] != observation["raw"]:
            raise ValueError(f"Archive observation changed on replay at block {height}")

    parents = {}
    for endpoint in ("archive", "onfinality"):
        header = rpc(endpoint, "chain_getHeader", [right["hash"]])
        if int(header["number"], 16) != right["height"] or header["parentHash"] != left["hash"]:
            raise ValueError(f"{endpoint}: the final two observations are not a parent and its child")
        parents[endpoint] = header["parentHash"]
    return dict(report, status="located", before=left, after=right, child_parent_hashes=parents)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("netuid", type=int)
    parser.add_argument("field", choices=SETTINGS)
    parser.add_argument("start", type=int)
    parser.add_argument("end", type=int)
    args = parser.parse_args()
    try:
        result = locate(args.netuid, args.field, args.start, args.end)
    except (ValueError, OSError, TypeError, KeyError, IndexError) as error:
        print(json.dumps({"status": "unavailable", "detail": str(error)}))
        return 2
    print(json.dumps(result, indent=2))
    return 0 if result["status"] == "located" else 1


if __name__ == "__main__":
    sys.exit(main())
