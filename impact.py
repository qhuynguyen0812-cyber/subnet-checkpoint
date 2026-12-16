"""Check one recorded Finney change against other subnets at exactly the same blocks."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import sys

from checkpoint import FINNEY, block_hash, call, decode, identify, read_storage, storage_keys
from ticket import LIMIT, SERVICES, canonical, record_calls, replay_pinned, replay_calls, unique_object


FORMAT = "subnet-checkpoint/impact-1"
MAX_CONTROLS = 15


def scope(ticket, controls):
    saved, versions = replay_pinned(ticket)
    if saved["status"] != "located":
        raise ValueError("A ticket with an adjacent change is required")
    if (type(controls) is not list or not 1 <= len(controls) <= MAX_CONTROLS
            or any(type(n) is not int or not 0 <= n <= 65535 for n in controls)
            or len(set(controls)) != len(controls) or saved["netuid"] in controls):
        raise ValueError("Choose 1 to 15 distinct comparison subnets other than the reported subnet")
    return saved, versions


def inspect(saved, versions, controls, rpc):
    ids = [saved["netuid"], *controls]
    field = saved["field"]
    keys = {key: (n, name) for n in ids for key, name in storage_keys(n).items()
            if name in ("NetworksAdded", field)}
    sides = ("before", "after")

    def probe(service):
        peer = identify(service, rpc)
        if peer["genesis"] != FINNEY or peer["finalized_height"] < saved["after"]["height"]:
            raise ValueError(f"{service}: wrong network or not yet finalized")
        samples = {}
        for side in sides:
            anchor = saved[side]
            height = anchor["height"]
            digest = block_hash(rpc(service, "chain_getBlockHash", [height]))
            if digest != anchor["hash"] or ((height == peer["finalized_height"]) !=
                                             (digest == peer["finalized_hash"])):
                raise ValueError(f"{service}: block hash does not match at {height}")
            if side == "after":
                header = rpc(service, "chain_getHeader", [digest])
                if (int(header["number"], 16) != height or
                        block_hash(header["parentHash"]) != saved["before"]["hash"]):
                    raise ValueError(f"{service}: broken parent link")
            runtime, raw = read_storage(service, digest, keys, rpc)
            if runtime != versions[digest]:
                raise ValueError(f"{service}: ticket runtime contradicted at {height}")
            values = {}
            for key, (n, name) in keys.items():
                value = decode(name, raw[key])
                if name == "NetworksAdded":
                    if value is not True:
                        raise ValueError(f"{service}: subnet {n} unconfirmed at {height}")
                else:
                    values[n] = {"value": value, "raw": raw[key]}
            if values[ids[0]]["raw"] != anchor["raw"]:
                raise ValueError(f"{service}: ticket value contradicted at {height}")
            samples[side] = (runtime, values)
        return samples

    with ThreadPoolExecutor(max_workers=2) as pool:
        left, right = pool.map(probe, SERVICES)
    if left != right:
        raise ValueError("Archives disagree on runtime or storage")
    rows = []
    for n in ids:
        before, after = (left[side][1][n] for side in sides)
        rows.append({"netuid": n, "before": before, "after": after,
                     "changed": before["raw"] != after["raw"]})
    return {"field": field, "source": ids[0], "rows": rows,
            "blocks": [dict(height=saved[s]["height"], hash=saved[s]["hash"],
                            runtime=left[s][0]) for s in sides]}


def capture(ticket, controls, rpc=call):
    saved, versions = scope(ticket, controls)
    report, responses = record_calls(lambda read: inspect(saved, versions, controls, read), rpc)
    return dict(format=FORMAT, ticket=ticket, controls=controls, report=report, responses=responses)


def replay_impact(bundle):
    if bundle["format"] != FORMAT:
        raise ValueError("Expected an impact-1 recording")
    controls = bundle["controls"]
    saved, versions = scope(bundle["ticket"], controls)
    report = replay_calls(lambda read: inspect(saved, versions, controls, read), bundle["responses"])
    if canonical(report) != canonical(bundle["report"]):
        raise ValueError("Recorded comparison disagrees with replay")
    return report


def cell(sample):
    if sample["raw"] is None:
        return "absent"
    return f"{json.dumps(sample['value'])} (`{sample['raw']}`)"


def render(report):
    parent, child = report["blocks"]
    changed = [str(row["netuid"]) for row in report["rows"] if row["changed"]]
    lines = [f"## {report['field']} at Finney block {child['height']:,}", "",
             f"Subnets with a stored change in this sample: **{', '.join(changed)}**.", "",
             f"| Subnet | {parent['height']:,} | {child['height']:,} | Storage |",
             "| --- | --- | --- | --- |"]
    for row in report["rows"]:
        status = "Changed" if row["changed"] else "Same"
        lines.append(f"| {row['netuid']} | {cell(row['before'])} | {cell(row['after'])} | {status} |")
    lines += ["", "Both archives agreed on the parent link, runtime and bytes for the selected subnets.",
              "An absent entry can have a runtime default. This comparison covers one setting, "
              "one block transition and only the listed subnets.", "",
              f"Parent `{parent['hash']}`", "", f"Child `{child['hash']}`", "",
              "Replay checks consistency. Use a fresh capture to check the records independently."]
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest="mode", required=True)
    live = modes.add_parser("capture", help="Read both archives and output one JSON bundle")
    live.add_argument("file", type=Path, help="Original ticket-1 JSON file")
    live.add_argument("controls", type=int, nargs="+", help="Comparison netuids")
    offline = modes.add_parser("render", help="Replay the whole bundle without network access")
    offline.add_argument("file", type=Path, help="Saved impact-1 JSON file")
    offline.add_argument("--json", action="store_true", help="Emit the recomputed comparison as JSON")
    args = parser.parse_args()
    try:
        with args.file.open("rb") as stream:
            payload = stream.read(LIMIT + 1)
        if len(payload) > LIMIT:
            raise ValueError("File exceeds 1 MiB")
        source = json.loads(payload, object_pairs_hook=unique_object)
        if args.mode == "capture":
            bundle = capture(source, args.controls)
            replay_impact(bundle)
            output = canonical(bundle)
            if len(output) + 2 > LIMIT:
                raise ValueError("Bundle exceeds 1 MiB")
        else:
            report = replay_impact(source)
            output = canonical(report) if args.json else render(report)
    except (ValueError, KeyError, TypeError, OSError, IndexError, AttributeError,
            OverflowError, RecursionError) as error:
        print(f"Cannot compare subnets: {error}", file=sys.stderr)
        return 2
    print(output)
    return 0


if __name__ == "__main__":
    sys.exit(main())
