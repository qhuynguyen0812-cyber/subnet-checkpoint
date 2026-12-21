"""Check a direct or proxied disable call using two public Finney archives."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import blake2b, sha256
import json
from pathlib import Path
import sys

from checkpoint import FINNEY, call, identify

EVENTS_KEY = "0x26aa394eea5630e07c48ae0c9558cef780d41e5e16056765bc8461851072c9d7"


def read_block(endpoint, parent, child):
    peer = identify(endpoint, call)
    if peer["genesis"] != FINNEY or peer["finalized_height"] < child["height"]:
        raise ValueError(f"{endpoint}: unexpected chain or block above finalized head")
    if call(endpoint, "chain_getBlockHash", [child["height"]]) != child["hash"]:
        raise ValueError(f"{endpoint}: child hash differs from the recorded receipt")
    block = call(endpoint, "chain_getBlock", [child["hash"]])["block"]
    if (block["header"]["parentHash"] != parent["hash"]
            or int(block["header"]["number"], 16) != child["height"]):
        raise ValueError(f"{endpoint}: unexpected parent or height")
    # The parent state supplies the runtime used to execute the child block.
    metadata = bytes.fromhex(call(endpoint, "state_getMetadata", [parent["hash"]])[2:])
    if "metadata_sha256" in parent and sha256(metadata).hexdigest() != parent["metadata_sha256"]:
        raise ValueError(f"{endpoint}: parent runtime metadata differs")
    events = call(endpoint, "state_getStorage", [EVENTS_KEY, child["hash"]])
    if not events:
        raise ValueError(f"{endpoint}: missing System.Events")
    return block["extrinsics"], events, metadata


def decode_change(extrinsics, raw_events, metadata, netuid=46):
    from scalecodec.base import RuntimeConfigurationObject, ScaleBytes
    from scalecodec.type_registry import load_type_registry_preset

    registry = RuntimeConfigurationObject()
    registry.update_type_registry(load_type_registry_preset("core"))
    layout = registry.create_scale_object("MetadataVersioned", data=ScaleBytes(metadata))
    layout.decode()
    registry.add_portable_registry(layout)
    entry = layout.get_metadata_pallet("System").get_storage_function("Events")

    def decode(type_name, raw):
        return registry.create_scale_object(type_name, data=ScaleBytes(raw), metadata=layout).decode()

    events = decode(entry.get_value_type_string(), raw_events)
    return match_change(events, extrinsics, netuid, lambda raw: decode("Extrinsic", raw)["call"])


def arguments(action):
    pairs = action["call_args"]
    args = {x["name"]: x["value"] for x in pairs}
    if len(args) != len(pairs):
        raise ValueError("Duplicate call argument")
    return args


def match_change(events, extrinsics, netuid, decode_call):
    """Require a single matching event and successful dispatch in the same extrinsic."""
    toggles = [(index, event) for index, event in enumerate(events)
               if event["module_id"] == "SubtensorModule" and event["event_id"] == "CommitRevealEnabled"
               and event["attributes"][0] == netuid]
    if len(toggles) != 1:
        raise ValueError("Expected exactly one commit/reveal event for this subnet")
    index, event = toggles[0]
    position = event["extrinsic_idx"]
    if (len(event["attributes"]) != 2 or event["attributes"][1] is not False or event["phase"] != "ApplyExtrinsic"
            or type(position) is not int or not 0 <= position < len(extrinsics)):
        raise ValueError("Disabling event is absent or unbound to a valid extrinsic")
    outcomes = [(i, x["event_id"]) for i, x in enumerate(events)
                if x["phase"] == "ApplyExtrinsic" and x["extrinsic_idx"] == position
                and x["module_id"] == "System" and x["event_id"] in ("ExtrinsicSuccess", "ExtrinsicFailed")]
    if len(outcomes) != 1 or outcomes[0][1] != "ExtrinsicSuccess" or outcomes[0][0] <= index:
        raise ValueError("No unique subsequent success event for the same extrinsic")
    encoded = extrinsics[position]
    action = decode_call(encoded)
    proxy_results = [(i, x["attributes"]) for i, x in enumerate(events)
                     if x["phase"] == "ApplyExtrinsic" and x["extrinsic_idx"] == position
                     and x["module_id"] == "Proxy" and x["event_id"] == "ProxyExecuted"]
    extra = {}
    if (action["call_module"], action["call_function"]) == ("Proxy", "proxy"):
        # An outer ExtrinsicSuccess alone cannot establish that the inner call worked.
        outer = arguments(action)
        # SCALE Option::None means the caller did not constrain the proxy type.
        # Preserve the distinction between None, an absent argument and Owner.
        if (set(outer) != {"real", "force_proxy_type", "call"}
                or outer["force_proxy_type"] not in (None, "Owner") or len(proxy_results) != 1):
            raise ValueError("Expected one proxy result with a supported type argument")
        proxy_index, attributes = proxy_results[0]
        if not index < proxy_index < outcomes[0][0] or attributes != {"result": {"Ok": ()}}:
            raise ValueError("The inner call has no subsequent successful proxy result")
        extra["proxy"] = {"method": "Proxy.proxy", "type": outer["force_proxy_type"],
                          "event_index": proxy_index, "result": "Ok"}
        action = outer["call"]
    elif proxy_results:
        raise ValueError("Unexpected proxy event on direct call")
    args = arguments(action)
    if ((action["call_module"], action["call_function"]) != ("AdminUtils", "sudo_set_commit_reveal_weights_enabled")
            or set(args) != {"netuid", "enabled"} or args["netuid"] != netuid or args["enabled"] is not False):
        raise ValueError("Extrinsic call or arguments do not match the event")
    return {**extra, "extrinsic_index": position, "extrinsic_hash": "0x" + blake2b(bytes.fromhex(encoded[2:]), digest_size=32).hexdigest(),
            "module": action["call_module"], "function": action["call_function"], "args": args,
            "event_index": index, "event": "SubtensorModule.CommitRevealEnabled",
            "event_values": list(event["attributes"]), "success_event_index": outcomes[0][0],
            "extrinsics_in_block": len(extrinsics), "events_in_block": len(events)}


def verified_pair(path):
    from ticket import LIMIT, replay_pinned, unique_object
    from verify_ticket import verify
    with path.open("rb") as stream:
        data = stream.read(LIMIT + 1)
    if len(data) > LIMIT:
        raise ValueError("Oversize recording")
    ticket = json.loads(data, object_pairs_hook=unique_object)
    saved, _ = replay_pinned(ticket)
    if (saved["status"] != "located" or saved["field"] != "CommitRevealWeightsEnabled"
            or saved["before"]["value"] is not True or saved["after"]["value"] is not False):
        raise ValueError("This decoder only covers commit/reveal changing from enabled to disabled")
    report = verify(ticket)
    if report["status"] != "confirmed":
        raise ValueError("Both archives must confirm the change before decoding")
    return report["before"], report["after"], report["netuid"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ticket", type=Path, help="Recheck a local disable ticket before decoding")
    options = parser.parse_args()
    if options.ticket:
        parent, child, netuid = verified_pair(options.ticket)
    else:
        saved = Path(__file__).parent / "docs" / "sn46-block-evidence.json"
        parent, child = json.loads(saved.read_bytes())["blocks"]
        netuid = 46
    providers = ["archive", "onfinality"]
    with ThreadPoolExecutor(max_workers=2) as pool:
        left, right = pool.map(lambda name: read_block(name, parent, child), providers)
    if left != right:
        raise ValueError("Archives disagree on extrinsics, events or execution metadata")
    result = decode_change(*left, netuid=netuid)
    result.update(height=child["height"], block_hash=child["hash"], parent_hash=parent["hash"],
                  genesis=FINNEY, providers=providers, parent_metadata_sha256=sha256(left[2]).hexdigest(),
                  events_sha256=sha256(bytes.fromhex(left[1][2:])).hexdigest())
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, KeyError, TypeError, ImportError, IndexError, AttributeError, RecursionError) as error:
        sys.exit(f"Could not verify the recorded call: {error}")
