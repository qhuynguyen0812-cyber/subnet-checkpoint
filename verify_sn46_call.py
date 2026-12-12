"""Reproduce the recorded SN46 call and event from two public Finney archives."""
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
    if sha256(metadata).hexdigest() != parent["metadata_sha256"]:
        raise ValueError(f"{endpoint}: parent runtime metadata differs")
    events = call(endpoint, "state_getStorage", [EVENTS_KEY, child["hash"]])
    if not events:
        raise ValueError(f"{endpoint}: missing System.Events")
    return block["extrinsics"], events, metadata


def decode_change(extrinsics, raw_events, metadata):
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
    toggles = [(index, event) for index, event in enumerate(events)
               if event["module_id"] == "SubtensorModule" and event["event_id"] == "CommitRevealEnabled"
               and event["attributes"][0] == 46]
    if len(toggles) != 1:
        raise ValueError("Expected one commit/reveal event for subnet 46")
    index, event = toggles[0]
    position = event["extrinsic_idx"]
    if (event["attributes"][1] is not False or event["phase"] != "ApplyExtrinsic"
            or type(position) is not int or not 0 <= position < len(extrinsics)):
        raise ValueError("Disabling event is absent or unbound to a valid extrinsic")
    outcomes = [(i, x["event_id"]) for i, x in enumerate(events)
                if x["phase"] == "ApplyExtrinsic" and x["extrinsic_idx"] == position
                and x["module_id"] == "System" and x["event_id"] in ("ExtrinsicSuccess", "ExtrinsicFailed")]
    if len(outcomes) != 1 or outcomes[0][1] != "ExtrinsicSuccess" or outcomes[0][0] <= index:
        raise ValueError("No unique subsequent success event for the same extrinsic")
    encoded = extrinsics[position]
    action = decode("Extrinsic", encoded)["call"]
    args = {a["name"]: a["value"] for a in action["call_args"]}
    if ((action["call_module"], action["call_function"]) != ("AdminUtils", "sudo_set_commit_reveal_weights_enabled")
            or set(args) != {"netuid", "enabled"} or args["netuid"] != 46 or args["enabled"] is not False):
        raise ValueError("Extrinsic call or arguments do not match the event")
    return {"extrinsic_index": position, "extrinsic_hash": "0x" + blake2b(bytes.fromhex(encoded[2:]), digest_size=32).hexdigest(),
            "module": action["call_module"], "function": action["call_function"], "args": args,
            "event_index": index, "event": "SubtensorModule.CommitRevealEnabled",
            "event_values": list(event["attributes"]), "success_event_index": outcomes[0][0],
            "extrinsics_in_block": len(extrinsics), "events_in_block": len(events)}


def main():
    saved = Path(__file__).parent / "docs" / "sn46-block-evidence.json"
    parent, child = json.loads(saved.read_bytes())["blocks"]
    providers = ["archive", "onfinality"]
    with ThreadPoolExecutor(max_workers=2) as pool:
        left, right = pool.map(lambda name: read_block(name, parent, child), providers)
    if left != right:
        raise ValueError("Archives disagree on extrinsics, events or execution metadata")
    result = decode_change(*left)
    result.update(height=child["height"], block_hash=child["hash"], parent_hash=parent["hash"],
                  genesis=FINNEY, providers=providers, parent_metadata_sha256=sha256(left[2]).hexdigest(),
                  events_sha256=sha256(bytes.fromhex(left[1][2:])).hexdigest())
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, KeyError, TypeError, ImportError) as error:
        sys.exit(f"Could not verify the recorded call: {error}")
