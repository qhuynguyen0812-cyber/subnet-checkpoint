# Subnet Checkpoint

A Bittensor operator investigating conflicting subnet settings can give a teammate one block height and a receipt. The tool asks two public RPC services about the same finalized block on Finney and records the bytes each returned. Python 3.10 or later is sufficient. All RPC methods are read-only.

## Try it

[Watch the recorded CLI demo](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/) · [Read the project pitch](PITCH.md) · [Inspect the receipt shown in the video](docs/finney-1-9703612.json)

From the repository directory, run any of these commands:

```sh
python checkpoint.py 1
python checkpoint.py 1 --right testnet
python checkpoint.py 65535
python -m unittest -v
```

The first command compares Finney and OnFinality. The second deliberately connects the second reader to Bittensor testnet. Both networks can report the same system name; the genesis hashes distinguish them. The third probes a netuid for which the captured storage reads were empty. For the two diagnostic cases, exit code 1 is expected. An RPC failure or unsupported layout returns exit code 2.

## What the captured run shows

At finalized height **9,701,103**, both RPCs reported that subnet 1 existed, its tempo was **99**, its weight-setting rate limit was **100**, and commit/reveal was enabled. The report contains each raw value alongside its decoded value. The controls were captured from live nodes in the same run.

| Live capture | Outcome |
| --- | --- |
| [Subnet 1](finney-1.json) | Both services returned the same block hash and the same four storage values. |
| [Finney paired with testnet](wrong-network.json) | Genesis differed, so the tool stopped before decoding any storage. |
| [Netuid 65535](missing-subnet.json) | Both services returned empty storage for the existence check. The tool did not confirm a subnet. |

To request the exact captured block again, run `python checkpoint.py 1 --height 9701103`. Public RPCs may prune historical state. The offline tests replay the saved responses, exercise differing head heights, and inject disagreements into copies of the captures.

## Find the block where a setting changed

On subnet 46, commit/reveal for weights switched from enabled at block **9,650,156** to disabled at **9,650,157**. The two blocks are parent and child. Both the Opentensor archive and OnFinality returned the same block hashes and storage bytes. Tempo stayed at 360. Neither block contained an explicit weight-setting rate limit.

If a ticket gives only a range of blocks, start with a live search:

```sh
python locate_change.py 46 CommitRevealWeightsEnabled 9649900 9650400
```

The [recorded search](docs/sn46-search.json) sampled 11 distinct heights across a range of 501. It narrowed the range on the Opentensor archive, then checked both final blocks with OnFinality and verified the parent link on both services. It locates one change even when a setting toggles several times. Finding the first change would require additional observations. Equal endpoint values produce `equal_endpoints` (exit 1), which leaves the interior undetermined. An unavailable block or a disagreement returns exit 2.

Run the comparison offline from a fresh checkout:

```sh
python diff_receipts.py docs/sn46-9650156.json docs/sn46-9650157.json
```

The output names the single changed field, `CommitRevealWeightsEnabled`, with `before: true` and `after: false`. To read the child block again from both archives, run `python recheck_receipt.py docs/sn46-9650157.json`. To capture another receipt at the same height, run `python checkpoint.py 46 --left archive --right onfinality --height 9650157`.

[Block hashes, parent links and runtime 498 storage layout](docs/sn46-block-evidence.json) · [Parent receipt](docs/sn46-9650156.json) · [Child receipt](docs/sn46-9650157.json)

### Which call changed the setting?

The [execution record](docs/sn46-call.json) identifies extrinsic **12** in block 9,650,157. It called `AdminUtils.sudo_set_commit_reveal_weights_enabled` with subnet 46 and `enabled=false`. Event **199** reported `CommitRevealEnabled(46, false)`. Event **202** recorded `System.ExtrinsicSuccess` for the same extrinsic. All indices are zero-based.

To reproduce this part of the investigation in a Python virtual environment:

```sh
python -m pip install scalecodec==1.3.0
python verify_sn46_call.py
```

This optional check retrieves the block body, raw events and parent runtime metadata from both archives. It compares the responses before decoding them and links the event and execution outcome by extrinsic index. The receipt and search commands above use only the Python standard library.

## How to read a result

The common height is the lower of the two finalized heads. Each peer must identify the same hash at that height before a storage query is made. The tool checks the runtime version at that hash, checks the returned block and key set, then decodes four SCALE values from `SubtensorModule`. A JSON `null` means the provider returned no explicit storage entry. A runtime-defined default can still apply.

An `agreed` result records agreement between the queried endpoints. It relies on those endpoints for finality and state, and does not verify a consensus or state-trie proof. The decoder supports Finney runtime versions 498 and 502 for these four maps. A new layout requires a decoder review. [Subtensor storage declarations](https://github.com/RaoFoundation/subtensor/blob/91ecc5cc1ee943ff2c783c0cca64ef49795f0ad8/pallets/subtensor/src/lib.rs)

## Intended use

When a support ticket arrives with two receipts, compare the snapshots offline:

```sh
python diff_receipts.py finney-1.json finney-1-9702238.json
```

The included live samples span 1,135 finalized blocks. Both providers reported the same four values at each endpoint of the interval. An empty `changes` object means those observations match; a setting may have changed and reverted between them. For a changed setting the output names its before and after values. A JSON null denotes absence of an explicit storage entry. The tool re-decodes each provider's raw bytes and checks the subnet, block heights, hashes and displayed values before comparing. Exit code 2 means the pair could not be compared. A saved receipt is an observation supplied by its author; independent verification requires fetching the pinned block again from a trusted source.

A subnet maintainer can attach a receipt to a support ticket when a miner and validator see different settings. A second operator can rerun the pinned-height query without a wallet or paid API key. An initial pilot would measure whether this reduces the time from a configuration report to a reproducible diagnosis. No pilot or adoption figures have been collected.

To recheck a receipt against the live services, run `python recheck_receipt.py finney-1.json`. Each service is queried independently. At height 9,701,103 Finney had already discarded the state (RPC 4003), while OnFinality still returned the four original values. The [two raw RPC responses](pinned-recheck-9701103.json) can be replayed in the test suite. A dashboard can distinguish a conflict (exit 1) from incomplete coverage (exit 2); both services matching returns 0.

The CLI, receipt comparison, recheck, tests and demo were developed during the December 2026 build window for the Bittensor Global Hackathon. Built with OpenAI Codex. Project owner: Quang Huy.
