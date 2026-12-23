"""Read a small queue of Finney tickets once. Suggest comparisons for a human."""
import argparse
from collections import Counter, defaultdict
from itertools import combinations
import json
from pathlib import Path
import sys

from compare_tickets import _compare_indexed, _index, _read

MAX_FILES = 16


def review(paths):
    """Return an offline report. IDs are one-based argument numbers, never paths."""
    if not 2 <= len(paths) <= MAX_FILES:
        raise ValueError("Supply 2 to 16 tickets")
    reports, groups, copies, pairs = [], defaultdict(list), {}, []
    for number, path in enumerate(paths, 1):
        row = {"id": number}
        reports.append(row)
        try:
            ticket = _read(path)
            summary, points = _index(ticket)
        except (OSError, ValueError, KeyError, TypeError, IndexError, AttributeError,
                OverflowError, RecursionError):
            row["action"] = "request_new_ticket"
            continue
        # Exclude annotations. Re-exporting the same recording is not corroboration.
        evidence = json.dumps([ticket["observation"], ticket["responses"]],
                              sort_keys=True, separators=(",", ":"), allow_nan=False)
        if evidence in copies:
            row.update(action="repeated_attachment", copy_of=copies[evidence])
            continue
        copies[evidence] = number
        row.update(summary)
        if summary["pair"]:
            row["action"] = "check_individually"
        elif summary["range"][1] - summary["range"][0] == 1:
            row["action"] = "equal_adjacent"
        else:
            row["action"] = "request_range"
        groups[summary["netuid"], summary["field"]].append((row, (summary, points)))

    disputed = set()
    for members in groups.values():
        for (a, first), (b, second) in combinations(members, 2):
            result = _compare_indexed(first, second)
            ids = [a["id"], b["id"]]
            item = {"ids": ids, "status": result["status"],
                    "shared_heights": result["shared_heights"]}
            if result["status"] == "inconclusive":
                item["equal_adjacent"] = [t["id"] for t in (a, b) if t["action"] == "equal_adjacent"]
                item["unresolved_range"] = [t["id"] for t in (a, b) if t["action"] == "request_range"]
            if result["status"] == "conflict":
                item["conflicts"] = result["conflicts"]
                disputed.update(ids)
            pairs.append(item)

    # A short search may agree with two long searches that contradict each other.
    # Avoid chaining matches and quarantine every suggestion touching a conflict.
    suggestions = []
    for pair in pairs:
        if pair["status"] != "same_change":
            continue
        if disputed.intersection(pair["ids"]):
            pair["withheld"] = True
            continue
        suggestions.append(pair["ids"])
        for number in pair["ids"]:
            reports[number - 1]["action"] = "review_together"
    for number in disputed:
        reports[number - 1]["action"] = "check_disagreement"
    counts = Counter(r["action"] for r in reports)
    possible = len(paths) * (len(paths) - 1) // 2
    return {"format": "subnet-checkpoint/queue-1", "network": "Finney",
            "evidence": "offline", "requires_human_review": True,
            "tickets": reports, "actions": dict(counts), "possible_pairs": possible,
            "checked_pairs": len(pairs), "pairs": pairs, "suggestions": suggestions}


def markdown(report):
    lines = ["## Finney ticket review", "",
             "Offline replay only. Confirm against trusted history before closing an issue.",
             "Numbers refer to input order. Repeated attachments inherit the original review.",
             "", "| Input | Subnet | Setting | Adjacent heights | Next step |",
             "| --- | --- | --- | --- | --- |"]
    labels = {"request_new_ticket": "Request a readable ticket",
              "request_range": "Find differing readings",
              "equal_adjacent": "Equal readings. Check both blocks",
              "check_disagreement": "Check disputed observations",
              "check_individually": "Review separately",
              "review_together": "Inspect the suggested pair",
              "repeated_attachment": "Repeated attachment"}
    for row in report["tickets"]:
        pair = row.get("pair")
        span = " -> ".join(str(p["height"]) for p in pair) if pair else "-"
        if row["action"] == "equal_adjacent":
            span = " -> ".join(map(str, row["range"]))
        action = labels[row["action"]]
        if "copy_of" in row:
            action += f' of input {row["copy_of"]}'
        lines.append(f'| {row["id"]} | {row.get("netuid", "-")} | '
                     f'{row.get("field", "-")} | {span} | {action} |')
    lines.extend(["", f'Compared {report["checked_pairs"]} of {report["possible_pairs"]} '
                  'possible pairs after grouping valid, distinct recordings by subnet and setting.', ""])
    for item in report["pairs"]:
        key = " and ".join(map(str, item["ids"]))
        status = item["status"]
        if item.get("withheld"):
            outcome = "Matching boundary. Hold because another comparison conflicts."
        elif status == "conflict":
            notes = []
            for diff in item["conflicts"]:
                heights = sorted({diff[side]["height"] for side in ("first", "second")})
                notes.append(", ".join(diff["fields"]) + " at " + "/".join(map(str, heights)))
            outcome = "Check " + ", ".join(notes) + "."
        elif status == "same_change":
            outcome = "Inspect together. Both recordings show the same change."
        elif status == "inconclusive":
            notes = []
            if item.get("equal_adjacent"):
                refs = ", ".join(map(str, item["equal_adjacent"]))
                notes.append(f"Consecutive readings match in input(s) {refs}. No intervening block.")
            if item.get("unresolved_range"):
                refs = ", ".join(map(str, item["unresolved_range"]))
                notes.append(f"Check the gap in input(s) {refs}. A change and reversal are possible.")
            outcome = " ".join(notes) or "At least one recording has matching endpoints."
        else:
            outcome = "Keep separate. The two change boundaries differ."
        lines.append(f"- Inputs {key}. {outcome}")
    return "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tickets", nargs="+", type=Path)
    parser.add_argument("--markdown", action="store_true", help="Print a support note")
    args = parser.parse_args(argv)
    if not 2 <= len(args.tickets) <= MAX_FILES:
        parser.error("Supply 2 to 16 tickets")
    report = review(args.tickets)
    print(markdown(report) if args.markdown else json.dumps(report, indent=2, allow_nan=False))
    if report["actions"].get("request_new_ticket"):
        return 2
    if report["actions"].get("check_disagreement") or report["actions"].get("request_range"):
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
