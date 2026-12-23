"""Compare two Bittensor RPC views of the same finalized subnet state."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import re
import sys
from urllib.request import Request, urlopen


FINNEY = "0x2f0555cc76fc2840a25a6ea3b9637146806f1f44b090c175ffde2a7e5ab36c03"
ENDPOINTS = {
    "finney": "https://entrypoint-finney.opentensor.ai",
    "archive": "https://archive.chain.opentensor.ai",
    "onfinality": "https://bittensor-finney.api.onfinality.io/public",
    "testnet": "https://test.finney.opentensor.ai",
}
FINNEY_PROVIDERS = {
    "finney": "opentensor", "archive": "opentensor", "onfinality": "onfinality",
}
VERIFIED_RUNTIMES = tuple(["node-subtensor", v] for v in (498, 502, 507, 508, 509, 600, 601, 602))

# SubtensorModule and storage item prefixes are Twox128 of their UTF-8 names.
# These four maps use the Identity hasher over a SCALE u16 NetUid.
PALLET = "658faa385070e074c85bf6b568cf0555"
MAPS = {
    "NetworksAdded": ("0e30450fc4d507a846032a7fa65d9a43", "bool"),
    "Tempo": ("7641384bb339f3758acddfd7053d3317", "u16"),
    "WeightsSetRateLimit": ("2d919f5b3b970cd2c91638872d3aa64c", "u64"),
    "CommitRevealWeightsEnabled": ("8fb0d3eb3d4ea01122652b09d1d43c65", "bool"),
}


def call(endpoint, method, params):
    body = json.dumps(dict(jsonrpc="2.0", id=1, method=method, params=params)).encode()
    request = Request(ENDPOINTS[endpoint], data=body, headers={"Content-Type": "application/json"})
    with urlopen(request, timeout=12) as response:
        result = json.load(response)
    if result.get("id") != 1 or result.get("jsonrpc") != "2.0":
        raise ValueError(f"{endpoint}: {method} returned an invalid RPC envelope")
    error = result.get("error")
    if isinstance(error, dict):
        raise ValueError(f"{endpoint}: {method} RPC {error.get('code')}: {str(error.get('message', ''))[:300]}")
    if "result" not in result:
        raise ValueError(f"{endpoint}: {method} returned no result")
    return result["result"]


def block_hash(value):
    if not isinstance(value, str) or not re.fullmatch(r"0x[0-9a-f]{64}", value):
        raise ValueError("Invalid or missing block hash")
    return value


def identify(endpoint, rpc):
    genesis = block_hash(rpc(endpoint, "chain_getBlockHash", [0]))
    head = block_hash(rpc(endpoint, "chain_getFinalizedHead", []))
    header = rpc(endpoint, "chain_getHeader", [head])
    return {"endpoint": endpoint, "genesis": genesis, "finalized_hash": head,
            "finalized_height": int(header["number"], 16)}


def storage_keys(netuid):
    suffix = netuid.to_bytes(2, "little").hex()
    return {"0x" + PALLET + prefix + suffix: name for name, (prefix, _) in MAPS.items()}


def decode(name, raw):
    if raw is None:
        return None  # No explicit stored override. Runtime defaults are separate.
    kind = MAPS[name][1]
    width = {"bool": 1, "u16": 2, "u64": 8}[kind]
    if not isinstance(raw, str) or not re.fullmatch("0x[0-9a-f]{" + str(2 * width) + "}", raw):
        raise ValueError(f"Invalid storage width or encoding for {name}")
    value = int.from_bytes(bytes.fromhex(raw[2:]), "little")
    if kind == "bool":
        if value > 1:
            raise ValueError(f"Invalid SCALE bool for {name}")
        return bool(value)
    return value


def read_storage(endpoint, block, keys, rpc):
    """Read exactly the requested keys, in any response order, at one block."""
    version = rpc(endpoint, "state_getRuntimeVersion", [block])
    runtime = [version["specName"], version["specVersion"]]
    if type(runtime[1]) is not int or runtime not in VERIFIED_RUNTIMES:
        raise ValueError(f"{endpoint}: unsupported runtime {runtime}; check storage layout before decoding")
    groups = rpc(endpoint, "state_queryStorageAt", [list(keys), block])
    if len(groups) != 1 or groups[0]["block"] != block:
        raise ValueError(f"{endpoint}: response is for a different block")
    changes = groups[0]["changes"]
    if not isinstance(changes, list) or any(
            not isinstance(row, (tuple, list)) or len(row) != 2 for row in changes):
        raise ValueError(f"{endpoint}: invalid storage change list")
    raw = dict(changes)
    if len(changes) != len(keys) or set(raw) != set(keys):
        raise ValueError(f"{endpoint}: missing, unexpected or duplicate storage key")
    return runtime, raw


def read_state(endpoint, block, keys, rpc):
    runtime, raw = read_storage(endpoint, block, keys, rpc)
    values = {name: decode(name, raw[key]) for key, name in keys.items()}
    return {"runtime": runtime, "raw": raw, "values": values}


def compare(left, right, netuid, rpc=call, height=None):
    if left == right or not 0 <= netuid <= 65535:
        raise ValueError("Choose two distinct endpoints and a netuid in the range 0..65535")
    if left in FINNEY_PROVIDERS and FINNEY_PROVIDERS[left] == FINNEY_PROVIDERS.get(right):
        raise ValueError("Choose services from different providers")
    with ThreadPoolExecutor(max_workers=2) as pool:
        peers = list(pool.map(lambda ep: identify(ep, rpc), (left, right)))
        report = {"netuid": netuid, "expected_genesis": FINNEY, "peers": peers}
        if any(p["genesis"] != FINNEY for p in peers):
            return dict(report, status="wrong_network")
        newest_common = min(p["finalized_height"] for p in peers)
        if height is None:
            height = newest_common
        elif not 0 <= height <= newest_common:
            raise ValueError(f"Requested height is outside 0..{newest_common} finalized on both endpoints")
        def common_hash(p):
            if p["finalized_height"] == height:
                return p["finalized_hash"]
            return block_hash(rpc(p["endpoint"], "chain_getBlockHash", [height]))
        hashes = list(pool.map(common_hash, peers))
        report.update(height=height, hashes=hashes)
        if hashes[0] != hashes[1]:
            return dict(report, status="different_finalized_blocks")
        keys = storage_keys(netuid)
        states = list(pool.map(lambda ep: read_state(ep, hashes[0], keys, rpc), (left, right)))
        for peer, state in zip(peers, states):
            peer["state"] = state
        if states[0] != states[1]:
            return dict(report, status="different_storage")
        if states[0]["values"]["NetworksAdded"] is not True:
            return dict(report, status="subnet_not_confirmed")
        return dict(report, status="agreed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("netuid", type=int)
    parser.add_argument("--left", choices=ENDPOINTS, default="finney")
    parser.add_argument("--right", choices=ENDPOINTS, default="onfinality")
    parser.add_argument("--height", type=int, help="Recheck a height already finalized on both endpoints")
    args = parser.parse_args()
    try:
        report = compare(args.left, args.right, args.netuid, height=args.height)
    except (ValueError, KeyError, TypeError, OSError) as error:
        print(json.dumps({"status": "unavailable", "detail": str(error)}))
        return 2
    print(json.dumps(report, indent=2))
    return 0 if report["status"] == "agreed" else 1


if __name__ == "__main__":
    sys.exit(main())
