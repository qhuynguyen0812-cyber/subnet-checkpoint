"""Audit one Finney storage layout without adding it to the runtime allowlist."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
import sys

from checkpoint import FINNEY, MAPS, block_hash, call, decode, identify, storage_keys

ARCHIVES = ("archive", "onfinality")


def describe_map(definitions, spec, kind):
    """Accept the Identity map keyed by a single little-endian NetUid."""
    if spec["hashers"] != ["Identity"]:
        raise ValueError("Storage key hasher changed")
    key = definitions[spec["key"]]
    if key["path"][-1:] != ["NetUid"]:
        raise ValueError("Expected NetUid")
    fields = key["def"]["composite"]["fields"]
    if len(fields) != 1 or definitions[fields[0]["type"]]["def"] != {"primitive": "u16"}:
        raise ValueError("NetUid layout changed")
    if definitions[spec["value"]]["def"] != {"primitive": kind}:
        raise ValueError("Storage value layout changed")


def derive(metadata, netuid):
    import xxhash
    from scalecodec.base import RuntimeConfigurationObject, ScaleBytes
    from scalecodec.type_registry import load_type_registry_preset

    def twox(text):
        return b"".join(xxhash.xxh64(text.encode(), seed=i).intdigest().to_bytes(8, "little")
                        for i in (0, 1))

    registry = RuntimeConfigurationObject()
    registry.update_type_registry(load_type_registry_preset("core"))
    layout = registry.create_scale_object("MetadataVersioned", data=ScaleBytes(metadata))
    layout.decode()
    registry.add_portable_registry(layout)
    types = {x["id"]: x["type"] for x in layout.value[1]["V14"]["types"]["types"]}
    pallet = layout.get_metadata_pallet("SubtensorModule")
    prefix = twox(pallet.value["storage"]["prefix"])
    keys, codecs = {}, {}
    for name, (_, kind) in MAPS.items():
        entry = pallet.get_storage_function(name)
        describe_map(types, entry.value["type"]["Map"], kind)
        arg, = entry.get_params_type_string()
        suffix = registry.create_scale_object(arg, metadata=layout).encode(netuid)
        key = prefix + twox(entry.value["name"]) + bytes(suffix.data)
        keys["0x" + key.hex()] = name
        codecs[name] = entry.get_value_type_string()
    if keys != storage_keys(netuid):
        raise ValueError("Derived keys differ from the CLI")

    def unpack(name, raw):
        if raw is None:
            return None
        return registry.create_scale_object(codecs[name], data=ScaleBytes(raw), metadata=layout).decode()

    return keys, unpack


def audit(height, netuid, rpc=call):
    if not 0 <= netuid <= 65535 or not 0 <= height < 2**64:
        raise ValueError("Expected a u16 subnet and a u64 height")

    def header(endpoint):
        peer = identify(endpoint, rpc)
        if peer["genesis"] != FINNEY or peer["finalized_height"] < height:
            raise ValueError("Wrong chain or height above finality")
        block = block_hash(rpc(endpoint, "chain_getBlockHash", [height]))
        if (peer["finalized_height"] == height) != (peer["finalized_hash"] == block):
            raise ValueError("Inconsistent finalized head")
        version = rpc(endpoint, "state_getRuntimeVersion", [block])
        if version["specName"] != "node-subtensor" or type(version["specVersion"]) is not int:
            raise ValueError("Unexpected runtime identity")
        raw = rpc(endpoint, "state_getMetadata", [block])
        if not raw.startswith("0x6d6574610e"):
            raise ValueError("This audit expects SCALE metadata V14")
        return block, version["specVersion"], bytes.fromhex(raw[2:])

    with ThreadPoolExecutor(max_workers=2) as pool:
        left, right = pool.map(header, ARCHIVES)
        if left != right:
            raise ValueError("Archives disagree on hash, runtime or metadata")
        block, version, metadata = left
        keys, unpack = derive(metadata, netuid)

        def storage(endpoint):
            return {k: rpc(endpoint, "state_getStorage", [k, block]) for k in keys}

        first, second = pool.map(storage, ARCHIVES)
        if first != second:
            raise ValueError("Archives disagree on stored bytes")

    fields = {}
    for key, name in keys.items():
        raw = first[key]
        value = unpack(name, raw)
        local = decode(name, raw)
        if type(value) is not type(local) or value != local:
            raise ValueError(f"Decoders disagree for {name}")
        fields[name] = dict(key=key, kind=MAPS[name][1], raw=raw, decoded=value)
    if fields["NetworksAdded"]["decoded"] is not True:
        raise ValueError("Could not confirm subnet existence")
    return dict(height=height, block=block, netuid=netuid, runtime=["node-subtensor", version],
                services=list(ARCHIVES), metadata_version=14, metadata_sha256=sha256(metadata).hexdigest(),
                key_layout="Identity(NetUid(u16))", fields=fields)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("height", type=int)
    parser.add_argument("netuid", type=int)
    args = parser.parse_args()
    try:
        print(json.dumps(audit(args.height, args.netuid), indent=2))
    except ImportError:
        sys.exit("Install scalecodec and xxhash as described in README.md")
    except Exception as error:
        sys.exit(f"Layout audit incomplete ({type(error).__name__}): {error}")
