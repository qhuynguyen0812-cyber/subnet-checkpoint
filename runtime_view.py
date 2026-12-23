"""Compare unpinned BTCLI output to two consecutive blocks in a replayed ticket."""
import argparse
import json
import math
import re
import sys
from pathlib import Path

from checkpoint import FINNEY, call, decode, identify, storage_keys
from ticket import LIMIT, SERVICES, replay_pinned, unique_object

METHOD = "SubnetInfoRuntimeApi_get_subnet_hyperparams_v3"
FORMAT = "subnet-checkpoint/hyperparams-1"
FIELDS = {
    "tempo": ("Tempo", 1, 16),
    "weights_rate_limit": ("WeightsSetRateLimit", 3, 64),
    "commit_reveal_weights_enabled": ("CommitRevealWeightsEnabled", 0, 1),
}
AUDITED = (498, 502, 507, 508, 509, 600, 601, 602)
NAME = re.compile(r"[a-zA-Z][a-zA-Z0-9_]{0,95}")


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


class Reader:
    """Small decoder for the V3 Option<Vec<HyperparamEntry>> response."""
    def __init__(self, text):
        require(type(text) is str and 2 < len(text) <= 131074 and
                re.fullmatch(r"0x(?:[0-9a-f]{2})+", text), "Malformed V3 bytes")
        self.data = bytes.fromhex(text[2:])
        self.offset = 0

    def take(self, n):
        pos = self.offset
        self.offset += n
        require(self.offset <= len(self.data), "Truncated V3 response")
        return self.data[pos:self.offset]

    def byte(self):
        return self.take(1)[0]

    def compact(self, bits):
        head = self.byte()
        mode = head & 3
        if mode == 3:
            size = 4 + (head >> 2)
            require(size * 8 <= bits, "Compact integer exceeds its field")
            value = int.from_bytes(self.take(size), "little")
            minimum = max(1 << 30, 1 << (8 * (size - 1)))
        else:
            body = bytes([head]) + self.take((1 << mode) - 1)
            value = int.from_bytes(body, "little") >> 2
            minimum = (0, 1 << 6, 1 << 14)[mode]
        require(minimum <= value < 1 << bits, "Invalid or noncanonical compact integer")
        return value

    def read_value(self, tag):
        if tag == 0:
            val = self.byte()
            require(val < 2, "Malformed V3 boolean")
            return bool(val)
        if 1 <= tag <= 5:
            return self.compact({1: 16, 2: 32, 3: 64, 4: 128, 5: 64}[tag])
        require(tag in (6, 7), "Unknown V3 value tag")
        self.take(8 if tag == 6 else 16)  # fixed point, outside the three supported fields
        return None


def unpack(text):
    r = Reader(text)
    require(r.byte() == 1, "No V3 subnet response")
    count = r.compact(32)
    require(1 <= count <= 512, "Invalid parameter count")
    seen, result = set(), {}
    for _ in range(count):
        size = r.compact(32)
        require(0 < size <= 96, "Invalid parameter name length")
        key = r.take(size).decode("ascii")
        require(NAME.fullmatch(key) and key not in seen, "Invalid or repeated V3 name")
        seen.add(key)
        tag = r.byte()
        start = r.offset
        value = r.read_value(tag)
        if key in FIELDS:
            require(tag == FIELDS[key][1], "Unexpected V3 type for " + key)
            result[key] = (value, "0x" + r.data[start:r.offset].hex())
    require(r.offset == len(r.data), "Extra bytes after V3 response")
    require(result.keys() == FIELDS.keys(), "Missing V3 field")
    return result


DETAIL_KEYS = {"netuid", "name", "value", "normalized", "kind", "doc", "owner_settable"}
CONTEXT_KEYS = {"network", "block", "block_hash", "block_number", "genesis", "hash", "height",
                "subnet", "format", "netuid", "name", "value", "hyperparameter", "normalized_value"}


class SubnetMismatch(ValueError):
    """The report explicitly names a different subnet."""


ROW_CONTEXT_KEYS = CONTEXT_KEYS - {"hyperparameter", "value", "normalized_value"}


def cli_input(document):
    """Separate v9 rows, a v11 raw listing and a v11 --name result.

    A netuid in a detail result restricts the comparison. None of the three
    formats supplies a verifiable network or block. Reject mixed envelopes.
    """
    if type(document) is list:
        require(1 <= len(document) <= 512, "Expected 1 to 512 BTCLI rows")
        require(not any(type(row) is dict and ROW_CONTEXT_KEYS.intersection(row)
                        for row in document), "Unexpected context in a BTCLI row")
        return document, None
    require(type(document) is dict and 1 <= len(document) <= 512, "Expected a BTCLI listing or detail")
    if "netuid" in document:
        require({"netuid", "name", "value"} <= document.keys() <= DETAIL_KEYS,
                "Expected one BTCLI parameter with netuid, name and value")
        netuid = document["netuid"]
        require(type(netuid) is int and 0 <= netuid < 65536, "Invalid BTCLI netuid")
        return [{"hyperparameter": document["name"], "value": document["value"]}], netuid
    require(not CONTEXT_KEYS.intersection(document) and
            all(type(v) in (bool, int) for v in document.values()),
            "Expected a flat mapping of raw BTCLI values")
    return [{"hyperparameter": k, "value": v} for k, v in document.items()], None


def cli_values(document, *, expected_netuid=None):
    rows, reported = cli_input(document)
    if expected_netuid is not None and reported is not None and reported != expected_netuid:
        raise SubnetMismatch("The report and ticket name different subnets.")
    found, seen = {}, set()
    for row in rows:
        require(type(row) is dict and "value" in row, "Expected a raw value in each row")
        name = row.get("hyperparameter")
        require(type(name) is str and NAME.fullmatch(name) and name not in seen,
                "Invalid or duplicate BTCLI parameter")
        seen.add(name)
        if name not in FIELDS:
            continue
        value = row["value"]
        bits = FIELDS[name][2]
        require((type(value) is bool if bits == 1 else
                 type(value) is int and 0 <= value < (1 << bits)), "Wrong BTCLI type or range for " + name)
        found[name] = value
    require(found, "No supported raw BTCLI parameters")
    return found


def pinned(ticket):
    """Only use repeated storage observations if all four maps agree at a hash."""
    obs, versions = replay_pinned(ticket)
    require(obs["range"][1] < 2**53, "Block range exceeds the browser's exact integer range")
    for queue in ticket["responses"].values():
        for method, _, reply in queue:
            if method == "chain_getHeader":
                height = reply["number"]
                require(type(height) is str and re.fullmatch(r"0x[0-9a-fA-F]+", height)
                        and int(height, 16) < 2**53, "Invalid block number")
    if obs["status"] == "located":
        pair = [obs["before"], obs["after"]]
    else:
        require(obs["range"][1] - obs["range"][0] == 1, "Need consecutive heights")
        pair = obs["archive_probes"]
    keys = storage_keys(obs["netuid"])
    items = []
    for point in pair:
        block = point["hash"]
        version = versions[block][1]
        require(version in AUDITED and point["height"] < 2**53, "Unsupported runtime or height")
        reads = []
        for service in SERVICES:
            for method, params, response in ticket["responses"][service]:
                if method == "state_queryStorageAt" and params[1] == block:
                    reads.append({keys[k]: raw for k, raw in response[0]["changes"]})
        require(reads and all(r == reads[0] for r in reads), "Inconsistent repeated storage read")
        items.append({"height": point["height"], "hash": block, "runtime": version,
                      "storage": reads[0]})
    return obs["netuid"], items


def params(netuid, block):
    return [METHOD, "0x" + netuid.to_bytes(2, "little").hex(), block]


def capture(ticket, rpc=call):
    """Explicit read-only mode. A file can never pick a URL or a method."""
    netuid, pair = pinned(ticket)
    rows = {}
    for peer in SERVICES:
        info = identify(peer, rpc)
        require(info["genesis"] == FINNEY and info["finalized_height"] >= pair[1]["height"],
                "Network or finality mismatch")
        reads = []
        for point in pair:
            block = point["hash"]
            require(rpc(peer, "chain_getBlockHash", [point["height"]]) == block,
                    "Different block at this height")
            if point is pair[1]:
                header = rpc(peer, "chain_getHeader", [block])
                require(header["parentHash"] == pair[0]["hash"] and
                        re.fullmatch(r"0x[0-9a-fA-F]+", header["number"]) and
                        int(header["number"], 16) == point["height"], "Unexpected parent or height")
            ver = rpc(peer, "state_getRuntimeVersion", [block])
            require(ver["specName"] == "node-subtensor" and type(ver["specVersion"]) is int and
                    ver["specVersion"] == point["runtime"], "Different runtime at this block")
            arg = params(netuid, block)
            reads.append(["state_call", arg, rpc(peer, "state_call", arg)])
        rows[peer] = reads
    record = {"format": FORMAT, "responses": rows}
    compare(ticket, record)
    return record


def portable(value):
    return str(value) if type(value) is int and value >= 2**53 else value


def compare(ticket, record, rows=None):
    """Compare typed values without inferring when or where the CLI was run."""
    netuid, pair = pinned(ticket)
    observed = {} if rows is None else cli_values(rows, expected_netuid=netuid)
    require(type(record) is dict and set(record) == {"format", "responses"} and
            record["format"] == FORMAT, "Expected V3 recording")
    responses = record["responses"]
    require(type(responses) is dict and set(responses) == set(SERVICES) and
            all(type(xs) is list and len(xs) == 2 for xs in responses.values()),
            "Expected two calls per provider")
    points = []
    for pos, point in enumerate(pair):
        encodings = []
        for service in SERVICES:
            row = responses[service][pos]
            require(type(row) is list and len(row) == 3 and row[0] == "state_call" and
                    row[1] == params(netuid, point["hash"]), "Wrong V3 method, subnet or block")
            encodings.append(row[2])
        require(encodings[0] == encodings[1], "Providers returned different V3 bytes")
        view = unpack(encodings[0])
        fields = {}
        for name, (key, _, _) in FIELDS.items():
            raw = point["storage"][key]
            stored = decode(key, raw)
            effective, payload = view[name]
            relation = ("absent" if raw is None else
                        "same" if stored == effective else "different")
            fields[name] = {"raw": raw, "stored": portable(stored), "relation": relation,
                            "effective": portable(effective), "payload": payload}
        points.append({**{k: point[k] for k in ("height", "hash", "runtime")}, "fields": fields})
    results = {}
    for name in FIELDS:
        value = portable(observed.get(name))
        matches = [pt["height"] for pt in points if pt["fields"][name]["effective"] == value]
        results[name] = {"reported": name in observed, "value": value, "matching_heights": matches}
    common = [pt["height"] for pt in points if observed and
              all(pt["height"] in results[k]["matching_heights"] for k in observed)]
    return {"format": "subnet-checkpoint/btcli-comparison-1", "mode": "offline",
            "network": "Finney", "netuid": netuid, "blocks": points,
            "cli_origin": "unknown" if observed else "not_supplied",
            **({"reported_netuid": rows["netuid"]} if type(rows) is dict and "netuid" in rows else {}),
            "recordings_authenticated": False,
            "cli": results, "matching_heights": common, "complete": len(observed) == len(FIELDS),
            "storage_sources": 2 if ticket["observation"]["status"] == "located" else 1,
            "review": any(field["relation"] == "different" for block in points
                          for field in block["fields"].values())}


def simulate(ticket, record, side):
    """Use a selected block's effective settings as a clearly marked example."""
    require(side in ("earlier", "later"), "Choose earlier or later")
    base = compare(ticket, record)
    fields = base["blocks"][int(side == "later")]["fields"]
    rows = []
    for name, data in fields.items():
        value = data["effective"]
        if name == "weights_rate_limit" and isinstance(value, str):
            value = int(value)  # Restore a portable u64 to its raw CLI type.
        rows.append({"hyperparameter": name, "value": value})
    report = compare(ticket, record, rows)
    report["cli_origin"] = "simulated"
    return report


def read_json(path, *, cli=False):
    with path.open("rb") as stream:
        buf = stream.read(LIMIT + 1)
    require(len(buf) <= LIMIT, "Input exceeds 1 MiB")
    return decode_json(buf.decode("utf-8-sig"), cli=cli)


def decode_json(text, *, cli=False):
    """Use identical JSON checks for disk inputs and embedded recordings."""
    def integer(v):
        require(len(v) <= (41 if cli else 20), "Oversized integer")
        return int(v)

    def finite(v):
        n = float(v)
        require(cli and math.isfinite(n), "Unexpected decimal or non-finite number")
        return n

    def depth(obj, level=0):
        require(level <= 24, "Input nested too deeply")
        if type(obj) in (dict, list):
            for child in obj.values() if type(obj) is dict else obj:
                depth(child, level + 1)

    doc = json.loads(text, object_pairs_hook=unique_object,
                     parse_int=integer, parse_constant=finite, parse_float=finite)
    depth(doc)
    return doc


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    cmds = parser.add_subparsers(dest="command", required=True)
    fresh = cmds.add_parser("capture", help="Read two public Finney archives")
    fresh.add_argument("ticket", type=Path)
    local = cmds.add_parser("compare", help="Replay files locally, without network access")
    local.add_argument("ticket", type=Path)
    local.add_argument("runtime", type=Path)
    source = local.add_mutually_exclusive_group()
    source.add_argument("--cli", type=Path, help="BTCLI 9 row array or 11 full / single parameter JSON")
    source.add_argument("--simulate", choices=("earlier", "later"),
                        help="Make a labeled example from a block in the recording")
    args = parser.parse_args(argv)
    try:
        ticket = read_json(args.ticket)
        if args.command == "capture":
            result = capture(ticket)
        else:
            record = read_json(args.runtime)
            if args.simulate:
                result = simulate(ticket, record, args.simulate)
            else:
                rows = read_json(args.cli, cli=True) if args.cli else None
                require(not args.cli or rows is not None, "Expected a BTCLI JSON report")
                result = compare(ticket, record, rows)
        print(json.dumps(result, indent=2, allow_nan=False))
        return 1 if result.get("review") else 0
    except SubnetMismatch:
        print("The report and ticket name different subnets. Choose a matching ticket.", file=sys.stderr)
        return 2
    except (ValueError, TypeError, OSError, OverflowError, IndexError, KeyError,
            RuntimeError, AttributeError, RecursionError):
        print("Cannot compare. Check the recording, V3 responses and raw JSON types.", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
