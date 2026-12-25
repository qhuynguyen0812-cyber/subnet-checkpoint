"""Replay the six Finney examples and measure ambiguity without network access."""
import argparse
import json
import sys
from pathlib import Path

from runtime_view import FIELDS, SubnetMismatch, compare, read_json

DOCS = Path(__file__).resolve().parent / "docs"
PAIRS = (("sn46", "sn46-ticket"), ("sn3", "sn3-ticket"),
         ("upgrade", "sn46-upgrade-601"))


def load_pairs():
    pairs = []
    for key, stem in PAIRS:
        ticket = read_json(DOCS / (stem + ".json"))
        record = read_json(DOCS / "btcli" / (key + "-runtime.json"))
        replay = compare(ticket, record)
        if replay["review"]:
            raise ValueError("Check stored and runtime values before using this example")
        pairs.append((ticket, record, replay))
    return pairs


def reports(subnet, fields):
    values = {k: fields[k]["effective"] for k in FIELDS}
    return {
        "tempo_only": {"tempo": values["tempo"]},
        "three_values": values,
        "tempo_with_id": {"netuid": subnet, "name": "tempo", "value": values["tempo"]},
    }


def experiment(pairs):
    """Use the actual report reader on every pair. Retain source labels for scoring only."""
    points = [(r["netuid"], b) for _, _, r in pairs for b in r["blocks"]]
    labels = [(n, b["hash"]) for n, b in points]
    if not labels or len(set(labels)) != len(labels):
        raise ValueError("Expected distinct subnet and hash pairs")
    cases = []
    totals = {}
    for source, origin in points:
        for mode, report in reports(source, origin["fields"]).items():
            matched = []
            excluded = 0
            for ticket, recording, target in pairs:
                try:
                    result = compare(ticket, recording, report)
                except SubnetMismatch:
                    if mode != "tempo_with_id" or source == target["netuid"]:
                        raise
                    excluded += len(target["blocks"])
                    continue
                if result["review"] or result["recordings_authenticated"]:
                    raise ValueError("Invalid trial evidence")
                for b in result["blocks"]:
                    if b["height"] in result["matching_heights"]:
                        matched.append({"netuid": result["netuid"], "height": b["height"],
                                        "hash": b["hash"]})
            if sum(m["netuid"] == source and m["hash"] == origin["hash"]
                   for m in matched) != 1:
                raise ValueError("The source must be among the matching readings")
            counts = {"comparisons": len(points), "matching": len(matched),
                      "other_subnet": sum(m["netuid"] != source for m in matched),
                      "same_subnet_other_block": sum(m["netuid"] == source and
                          m["hash"] != origin["hash"] for m in matched),
                      "excluded_by_id": excluded, "ambiguous_reports": int(len(matched) > 1)}
            row = totals.setdefault(mode, {k: 0 for k in counts})
            for key, number in counts.items():
                row[key] += number
            cases.append({"mode": mode, "source_subnet": source, "source_height": origin["height"],
                          "source_hash": origin["hash"], "simulated_report": report,
                          "matches": matched, "counts": counts})
    return {"format": "subnet-checkpoint/ambiguity-1", "network": "Finney",
            "readings": len(points), "reports_simulated": True, "recordings_authenticated": False,
            "scope": "Six selected historical readings. No operator or population estimates.",
            "totals": totals, "cases": cases}


def replay_export(study):
    """Build the browser's wire format from Python's independent comparisons."""
    runs = []
    for mode, total in study["totals"].items():
        cases = [{k: v for k, v in row.items() if k not in ("counts", "mode")}
                 for row in study["cases"] if row["mode"] == mode]
        runs.append({"mode": mode, "original": len(cases),
                     "same_subnet_other_block": total["same_subnet_other_block"],
                     "other_subnet": total["other_subnet"],
                     "excluded": total["comparisons"] - total["matching"],
                     "cases": cases})
    return {"format": "subnet-checkpoint/replay-study-1", "network": study["network"],
            "reports_simulated": study["reports_simulated"],
            "recordings_authenticated": study["recordings_authenticated"], "results": runs}


def check_replay(actual, expected, path="$"):
    """Report the first differing reference path without printing imported data."""
    if type(actual) is not type(expected):  # True and 1 must stay distinct.
        raise ValueError(f"{path} has the wrong type")
    if isinstance(expected, dict):
        for key, child in expected.items():
            if key not in actual:
                raise ValueError(f"{path}.{key} is missing")
            check_replay(actual[key], child, f"{path}.{key}")
        if len(actual) != len(expected):
            raise ValueError(f"{path} contains extra fields")
    elif isinstance(expected, list):
        if len(actual) != len(expected):
            raise ValueError(f"{path} expects {len(expected)} entries")
        for index, child in enumerate(expected):
            check_replay(actual[index], child, f"{path}[{index}]")
    elif actual != expected:
        raise ValueError(f"{path} differs from the local replay")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check-replay", type=Path, metavar="FILE",
                        help="Compare a Save results JSON export with a fresh offline run.")
    args = parser.parse_args(argv)
    if args.check_replay is not None:
        try:
            data = read_json(args.check_replay)
        except (OSError, ValueError, RecursionError):
            print("Use a readable UTF-8 JSON export from Save results (up to 1 MiB).",
                  file=sys.stderr)
            return 2
    try:
        study = experiment(load_pairs())
    except (OSError, ValueError, RecursionError):
        print("Unable to replay the reference files. Check your local copy.", file=sys.stderr)
        return 2
    if args.check_replay is None:
        print(json.dumps(study, indent=2))
        return 0
    try:
        check_replay(data, replay_export(study))
    except ValueError as error:
        print(f"Replay mismatch. {error}. Use Save results from the same release.",
              file=sys.stderr)
        return 1
    print(json.dumps({"matches_reference": True, "network": study["network"],
                      "reports": len(study["cases"]),
                      "comparisons": sum(t["comparisons"] for t in study["totals"].values()),
                      "reports_simulated": True, "recordings_authenticated": False}, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
