"""Replay the six Finney examples and measure ambiguity without network access."""
import json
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


if __name__ == "__main__":
    print(json.dumps(experiment(load_pairs()), indent=2))
