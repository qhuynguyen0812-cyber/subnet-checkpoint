"""Capture a Finney change investigation or replay it offline as a support ticket."""
import argparse
import json
import sys
from collections import deque
from pathlib import Path

from checkpoint import call
from locate_change import SETTINGS, locate

SERVICES = ("archive", "onfinality")
FORMAT = "subnet-checkpoint/ticket-1"
LIMIT = 1024 * 1024


def record_calls(operation, rpc):
    # locate runs the two providers concurrently. Each provider's own requests
    # are sequential, so a queue per provider avoids ordering races on replay.
    responses = {service: [] for service in SERVICES}

    def record(service, method, params):
        result = rpc(service, method, params)
        if method == "chain_getHeader":
            result = {key: result[key] for key in ("number", "parentHash") if key in result}
        elif method == "state_getRuntimeVersion":
            result = {key: result[key] for key in ("specName", "specVersion")}
        responses[service].append([method, params, result])
        return result

    return operation(record), responses


def capture(netuid, field, start, end, rpc=call):
    observation, responses = record_calls(lambda read: locate(netuid, field, start, end, read), rpc)
    return {"format": FORMAT, "observation": observation, "responses": responses}


def canonical(value):
    return json.dumps(value, sort_keys=True, allow_nan=False, separators=(",", ":"))


def replay_calls(operation, responses):
    """Replay exactly the requested sequence on each service, without network access."""
    if set(responses) != set(SERVICES) or any(type(q) is not list for q in responses.values()):
        raise ValueError("Expected two service queues")
    queues = {name: deque(rows) for name, rows in responses.items()}

    def read(service, method, params):
        if not queues[service]:
            raise ValueError(f"Missing {service} response for {method}")
        saved_method, saved_params, result = queues[service].popleft()
        if saved_method != method or canonical(saved_params) != canonical(params):
            raise ValueError(f"Unexpected request in {service} recording for {method}")
        return result

    result = operation(read)
    if any(queues.values()):
        raise ValueError("Unused responses in recording")
    return result


def replay(ticket):
    """Recompute the result from the recorded responses. No network fallback."""
    if ticket["format"] != FORMAT or set(ticket["responses"]) != set(SERVICES):
        raise ValueError("Expected a ticket from the two Finney archives")
    saved = ticket["observation"]
    start, end = saved["range"]
    netuid, field = saved["netuid"], saved["field"]
    if any(type(n) is not int for n in (netuid, start, end)) or end > 2**64 - 1:
        raise ValueError("Invalid subnet or block range")
    calculated = replay_calls(lambda read: locate(netuid, field, start, end, read),
                              ticket["responses"])
    if canonical(calculated) != canonical(saved):
        raise ValueError("Recorded summary disagrees with replay")
    return calculated


def replay_pinned(ticket):
    """Index runtime identities by hash only after consuming the exact RPC queues."""
    saved = replay(ticket)
    versions = {}
    for rows in ticket["responses"].values():
        for method, args, reply in rows:
            if method != "state_getRuntimeVersion":
                continue
            version = [reply["specName"], reply["specVersion"]]
            if versions.setdefault(args[0], version) != version:
                raise ValueError("Two runtimes recorded for one block")
    return saved, versions


def render(ticket):
    result, versions = replay_pinned(ticket)
    start, end = result["range"]
    samples = len(result["archive_probes"])
    calls = sum(len(rows) for rows in ticket["responses"].values())
    lines = [f"## Finney subnet {result['netuid']} / {result['field']}", ""]
    if result["status"] == "located":
        lines.extend(["One change located. Earlier or later changes may also exist.", "",
                      "| Block | Stored value | SCALE bytes | Block hash |",
                      "| --- | --- | --- | --- |"])
        for side in ("before", "after"):
            probe = result[side]
            value = json.dumps(probe["value"]) if probe["raw"] is not None else "absent"
            raw = probe["raw"] or "absent"
            lines.append(f"| {probe['height']} | {value} | {raw} | `{probe['hash']}` |")
        lines.extend(["", "Opentensor and OnFinality agreed on both blocks, the stored settings "
                      "and the parent link. An absent entry may have a runtime default."])
    elif end == start + 1:
        lines += ["Matching stored values at consecutive heights. Only Opentensor was sampled.", ""]
        for probe in result["archive_probes"]:
            raw = probe["raw"] or "absent"
            version = versions[probe["hash"]][1]
            lines.append(f"- {probe['height']} / v{version} / {raw} / `{probe['hash']}`")
        lines += ["", "Check both archives and the parent link with `verify_ticket.py --adjacent`. "
                  "Runtime defaults can differ when a storage entry is absent."]
    else:
        lines.append("Inconclusive. The archive returned equal stored "
                     "values at both ends. A change inside the range is still possible. No second provider was queried.")
    lines.extend(["", f"Sampled {samples} distinct heights across {end - start + 1} blocks "
                  f"({start} through {end}). The recording contains {calls} RPC responses.",
                  "", "Offline replay checks internal consistency. The file comes from its author. "
                  "Independently check important observations against trusted nodes.", "",
                  f"`python locate_change.py {result['netuid']} {result['field']} {start} {end}`"])
    return "\n".join(lines)


def unique_object(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("Duplicate JSON keys in recording")
    return obj


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest="mode", required=True)
    live = modes.add_parser("capture", help="Read public RPCs and print a JSON recording")
    live.add_argument("netuid", type=int)
    live.add_argument("field", choices=SETTINGS)
    live.add_argument("start", type=int)
    live.add_argument("end", type=int)
    offline = modes.add_parser("render", help="Print a Markdown report without contacting any RPC")
    offline.add_argument("recording", type=Path)
    args = parser.parse_args()
    try:
        if args.mode == "capture":
            ticket = capture(args.netuid, args.field, args.start, args.end)
            replay(ticket)
            output = canonical(ticket)
            if len(output) + 2 > LIMIT:
                raise ValueError("Recording exceeds 1 MiB")
        else:
            with args.recording.open("rb") as stream:
                payload = stream.read(LIMIT + 1)
            if len(payload) > LIMIT:
                raise ValueError("Recording exceeds 1 MiB")
            ticket = json.loads(payload, object_pairs_hook=unique_object)
            output = render(ticket)
    except (ValueError, KeyError, TypeError, OSError, IndexError, AttributeError,
            OverflowError, RecursionError) as error:
        print(f"Cannot produce ticket: {error}", file=sys.stderr)
        return 2
    print(output)
    return 0 if ticket["observation"]["status"] == "located" else 1


if __name__ == "__main__":
    sys.exit(main())
