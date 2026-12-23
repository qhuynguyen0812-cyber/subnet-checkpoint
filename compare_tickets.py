"""Compare two Finney support recordings offline, including overlapping probes."""
import argparse
import json
from pathlib import Path
import sys

from ticket import LIMIT, replay_pinned, unique_object


def _index(ticket):
    result, versions = replay_pinned(ticket)
    points = {}
    for probe in result["archive_probes"]:
        height, block = probe["height"], probe["hash"]
        if height > 2**53 - 1:
            raise ValueError("Block height exceeds the portable JSON integer range")
        points[height] = {"height": height, "hash": block, "runtime": versions[block][1],
                          "raw": probe["raw"]}
    pair = [points[result[k]["height"]] for k in ("before", "after")] if result["status"] == "located" else None
    summary = {"netuid": result["netuid"], "field": result["field"], "range": result["range"],
               "samples": len(points), "reads": sum(map(len, ticket["responses"].values())),
               "pair": pair}
    return summary, points


def compare_tickets(first, second):
    """Return a bounded, path-free report only after both replays have succeeded."""
    return _compare_indexed(_index(first), _index(second))


def _compare_indexed(first, second):
    """Compare two results of _index after full replay."""
    a, left = first
    b, right = second
    report = {"format": "subnet-checkpoint/comparison-1", "network": "Finney",
              "evidence": "offline", "first": a, "second": b, "shared_heights": [],
              "conflicts": []}
    if (a["netuid"], a["field"]) != (b["netuid"], b["field"]):
        return dict(report, status="different_scope")
    shared = report["shared_heights"] = sorted(left.keys() & right.keys())
    conflicts = report["conflicts"]
    for height in shared:
        x, y = left[height], right[height]
        changed = [k for k in ("hash", "runtime", "raw") if x[k] != y[k]]
        if changed:
            conflicts.append({"fields": changed, "first": x, "second": y})
    other = {p["hash"]: p for p in right.values()}
    for n, x in sorted(left.items()):
        y = other.get(x["hash"])
        if y and n != y["height"]:
            conflicts.append({"fields": ["height"], "first": x, "second": y})
    if conflicts:
        status = "conflict"
    elif not a["pair"] or not b["pair"]:
        status = "inconclusive"
    elif a["pair"] == b["pair"]:
        status = "same_change"
    else:
        status = "different_change"
    return dict(report, status=status)


def _read(path):
    with path.open("rb") as stream:
        payload = stream.read(LIMIT + 1)
    if len(payload) > LIMIT:
        raise ValueError("Ticket exceeds 1 MiB")
    def reject(_):
        raise ValueError("Non-integer JSON number")
    return json.loads(payload.decode("utf-8-sig"), object_pairs_hook=unique_object,
                      parse_float=reject, parse_constant=reject)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("first", type=Path)
    parser.add_argument("second", type=Path)
    args = parser.parse_args(argv)
    try:
        report = compare_tickets(_read(args.first), _read(args.second))
    except (OSError, ValueError, KeyError, TypeError, IndexError, AttributeError,
            OverflowError, RecursionError):
        print("Cannot compare. Check each ticket with ticket.py render.", file=sys.stderr)
        return 2
    print(json.dumps(report, indent=2, allow_nan=False))
    return 0 if report["status"] == "same_change" else 1


if __name__ == "__main__":
    sys.exit(main())
