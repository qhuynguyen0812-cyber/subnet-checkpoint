# Subnet Checkpoint

A Bittensor operator investigating conflicting subnet settings can give a teammate one block height and a receipt. The tool asks two public RPC services about the same finalized block on Finney and records the bytes each returned. Python 3.10 or later is sufficient. All RPC methods are read-only.

**Reproduce a change on subnet 46.** [Open the recorded ticket](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/workbench.html) to see commit/reveal turn off at block **9,650,157**. The search sampled 11 heights across 501 blocks. [Extrinsic 12 and events 199 and 202](docs/sn46-call.json) identify the successful call. The 62 recorded RPC responses let a teammate inspect the search offline. A fresh network read is still needed to authenticate the data.

**Did a delegated call actually succeed?** [Open subnet 120](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/workbench.html?case=120#execution). The outer transaction and its inner call have separate results. Select **Try without event 192**. The recorded setting still changes, but the workbench withdraws attribution. Restore the event to see why. [Repeat both checks](#which-call-changed-the-setting).

**Did commit/reveal switch off at an upgrade?** [Replay subnet 3](#replay-three-runtimes). The search crossed three runtime versions. Both adjacent blocks used version 600.

**Did other subnets change too?** [Compare five subnets at the same two blocks](#did-the-same-setting-change-on-other-subnets). A fresh two-provider check found one stored change among the five.

<details>
<summary>Follow the investigation in three screenshots</summary>

**1. The two readings**

Commit/reveal was on at block 9,650,156 and off one block later. Both reports fit.

![The parent at 9,650,156 shows 0x01 and the child at 9,650,157 shows 0x00.](docs/sn46-change.png)

**2. The search**

By step five the search has narrowed 501 blocks to 32. The orange bar marks that interval.

![The selected midpoint returns 0x00 and narrows the upper bound to 9,650,181.](docs/sn46-search.png)

**3. The operation**

Extrinsic 12 turned the setting off. Event 199 recorded the change and event 202 confirmed success.

![Extrinsic 12 disabled commit/reveal. Event 199 recorded it and 202 confirmed success.](docs/sn46-execution.png)

</details>

## Compare two tickets offline

[Compare a 501-block search with a two-block recording](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/workbench.html#compare). A maintainer has 62 recorded RPC replies. A second search used just 35. Both found the same change on subnet 46. To check two files from your device, choose **Open ticket**, expand **Compare a second ticket** and choose **Choose second ticket**. Save the comparison to attach it to an incident.

The following command needs only Python 3.10 or later. It reads local files and writes the same [comparison JSON](docs/sn46-comparison.json) as the browser.

```sh
python compare_tickets.py docs/sn46-ticket.json docs/sn46-browser.json
```

| Exit | JSON status | Next step for a support queue |
| --- | --- | --- |
| 0 | `same_change` | Link as a possible duplicate. Independently check the pair before closing. |
| 1 | `conflict` | Hold the case. Check the disputed hashes, heights, runtimes or stored bytes against trusted data. |
| 1 | `different_change` | Keep the two changes separate. One interval can contain multiple changes. |
| 1 | `different_scope` | Check the subnet number and setting. |
| 1 | `inconclusive` | At least one search has equal endpoints. Request a narrower range. |
| 2 | No JSON | A file could not be replayed. Inspect each with `python ticket.py render`. |

The reader reconstructs both searches before it compares results. Each file is limited to 1 MiB. The portable report uses safe integer heights, preserves the selected setting as hex bytes or null, and leaves out file paths, annotations, response queues and unrelated settings. It checks every shared sample in scope, even outside the final pair. Conflicting samples take precedence over matching pairs or equal endpoints. Reusing a single block hash at two heights also counts as a conflict. Unsampled heights remain unknown.

These are unsigned recordings. Two identical files can pass. An offline match cannot establish independent sources, chain finality or the cause of the change. Run `python verify_ticket.py docs/sn46-ticket.json` for fresh reads of the pair. Execution events require a separate check.

Run `python -m unittest test_compare_tickets` and `node --test test_compare.mjs` to compare the two implementations across real and synthetic cases. The latter requires Python and Node 22+.

## Try it

[Audit the supported layouts](#check-a-finney-runtime) · [Compare three runtime 600 samples](layout-600.json)

[Replay the subnet 46 ticket in your browser](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/workbench.html). Step through the search from 501 blocks to one adjacent pair. Select **Try an altered copy** to break the recorded parent link, then restore the original. **Open ticket** reads JSON on this device. Once loaded, the page needs no network for local files. A replay establishes internal consistency only. Choose **Check both archives** to compare both blocks with fresh data. For the command line, expand **Verify with Python**.

### Create a ticket in the browser

1. [Open New ticket](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/workbench.html#capture). Choose a Finney subnet and one of three settings. Enter the first and last finalized heights you want to compare.
2. Select **Start search**. Opentensor samples the interval. If the endpoints differ, the search narrows it to one adjacent change. Then both services check the two blocks, storage values, runtime versions and parent link.
3. Choose **Save ticket JSON**, then **Open ticket** to review it locally. The separate **Save note** button writes a human-readable summary. A teammate can independently replay the JSON in Python.

| Starting evidence | Blocks to enter | Reads in the saved example | Expected observation |
| --- | --- | --- | --- |
| Two conflicting reports on subnet 46 | 9649900 to 9650400 | [62](docs/sn46-ticket.json) | 11 sampled heights narrow the interval to one pair |
| The two heights are already known | 9650156 to 9650157 | [35](docs/sn46-browser.json) | Same parent and child, with commit/reveal switching off |

Replay the short browser recording offline from the repository root.

```sh
python ticket.py render docs/sn46-browser.json
```

The browser runs the same search twice, first using public data and then replaying the exact serialized bytes before enabling download. Python implements its own search. The JSON preserves unsigned 64-bit values as full decimal integers. Response queues contain public reads and omit HTTP metadata. Inspect a ticket before sharing it.

**Limits.** The start and end can be at most 65,536 blocks apart. The request ceiling is 83 reads in 90 seconds. Each reply is limited to 128 KiB and the complete ticket to 1 MiB. Requests start only when you choose **Start search**. Providers see your IP, heights and subnet keys. **Stop search** discards partial data. Switching files or editing a parameter clears the previous download.

Matching endpoints leave the interval unresolved. Only Opentensor is queried in that case. Try a narrower range with differing values. Missing historical state, an unsupported runtime, a provider conflict or a broken parent link stops capture. If browser access fails, expand **Run this search with Python**. The sample event trace appears only when both hashes and the setting match the separately decoded case.

### Hand the case to the next operator

[Preview the operator note](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/workbench.html#handoff) and select **Save note**. The local text file identifies the subnet and setting, preserves the two hashes and exact bytes, and gives the next reviewer a command to repeat the search. No filename, annotations, raw responses or wallet details are included.

1. Start offline after loading the example. The note says **Recording only**. Matching endpoints get a separate warning because they can hide a change and a reversal.
2. Optionally check both archives. The note now gives a UTC timestamp and separate outcomes. A disagreement takes priority over a missing answer. A stored value conflict includes the height and the two readings.
3. Start another check or switch files. The previous note disappears immediately. Stopping a check returns to a recording-only note. A broken replay produces no note.

A downloaded note is unsigned and can be edited. Use the hashes to compare independent results. A network match covers the two blocks and selected setting only. Run `node --test test_browser.mjs test_live.mjs test_brief.mjs test_capture.mjs` to exercise capture, replay, the network adapter and handoff without network access.

### Can I trust this recording?

**Check both archives** starts up to 20 read-only requests to Opentensor and OnFinality. Each service sees your IP, block queries and subnet storage keys. The browser reconstructs the requests locally and sends no ticket, filename, wallet or key. There is no automatic retry. Changing tickets or starting the altered-copy exercise clears the result.

* **Match on both** means both services returned the expected block hashes, parent link and stored bytes for this setting with the recorded Finney runtime at each block. It covers two heights. It cannot prove the entire history or authenticate the separate call record.
* **Conflict** identifies a disagreement and takes priority over an unavailable peer. Check the raw bytes and hashes in **Inspect the live comparison** before acting.
* **Incomplete** means at least one source could not confirm the change. Archive retention, browser access, timeouts or an unknown runtime can cause this. Keep the offline replay separate and try the Python check below.

Run `node --test test_live.mjs` for deterministic checks with recorded responses, including a pruned archive, conflicting bytes and a broken parent. The browser displays unsigned 64-bit values above JavaScript’s safe range as decimal strings in the comparison JSON.

The browser independently reconstructs storage keys, decodes the SCALE values, consumes the two RPC queues and checks every reported probe. It supports ticket-1 captures of up to 1 MiB, safe integer block heights and full unsigned 64-bit storage values. Unknown runtimes stop replay. For a local browser session, run `python -m http.server 8090 --bind 127.0.0.1 --directory docs` and open <http://127.0.0.1:8090/workbench.html>. To compare the browser logic with the Python reference, run `node --test test_browser.mjs` with Node 22+ and Python available. The original CLI still needs only Python.

[Watch the 62-second investigation](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/#walkthrough) · [Run the operator exercise](PILOT.md) · [Read the pitch](PITCH.md)

The browser links a matching subnet 46 ticket to a separate [decoded execution record](docs/sn46-call.json) using both block hashes, height, network, field and values. This record loads with the page. Replay still works if that file is unavailable. To check the events yourself, [query the archives and decode the call](#which-call-changed-the-setting).

[Earlier CLI video on subnet 1](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/cli-subnet-1.mp4) · [Its saved receipt](docs/finney-1-9703612.json)

From the repository directory, run any of these commands:

```sh
python checkpoint.py 1
python checkpoint.py 1 --right testnet
python checkpoint.py 65535
python -m unittest -v
```

The first command compares Finney and OnFinality. The second deliberately connects the second reader to Bittensor testnet. Both networks can report the same system name; the genesis hashes distinguish them. The third probes a netuid for which the captured storage reads were empty. For the two diagnostic cases, exit code 1 is expected. An RPC failure or unsupported layout returns exit code 2.

## Send one file with a support ticket

Suppose a miner and a validator see different settings. A teammate wants to reproduce the investigation after an RPC has discarded old blocks. Download the [sample ticket](docs/sn46-ticket.json) with the repository and replay it without network access, external packages or a wallet.

```sh
python ticket.py render docs/sn46-ticket.json
```

The [resulting Markdown](docs/sn46-ticket.md) names the two adjacent blocks, their hashes, the raw bytes and the decoded values. On subnet 46, commit/reveal switched from enabled to disabled. To make a new ticket, run the following with network access and attach the JSON file to the issue.

```sh
python ticket.py capture 46 CommitRevealWeightsEnabled 9649900 9650400 > investigation.json
python ticket.py render investigation.json
```

Both commands return 0 for a located change, 1 for matching endpoints with an unknown interior and 2 for unavailable or inconsistent evidence. Capture writes a JSON recording for cases 0 and 1. Render writes Markdown to standard output. Keep the recording under 1 MiB.

### What a replay establishes

Each service has its own ordered list of requests and responses. Capture keeps the header and runtime fields used by the search. Replay runs the same search from scratch using only those recordings. It checks each method and argument, decodes the stored bytes, compares the two providers at the boundary and checks the parent link. Missing or unused responses and a modified summary cause an error. For matching endpoints the search stops early after reading only the archive.

The file is supplied by the person who captured it. A consistent recording can still be fabricated. For independent verification, check the reported change with the command below or rerun the search printed in the report while historical state is available. The separate execution check below identifies the call that made the change.

### Check a reported change against live archives

A support bot can check the exact claim in a ticket without repeating the search. Run the following in the repository with Python 3.10 or later.

```sh
python verify_ticket.py docs/sn46-ticket.json
```

The command first replays the whole ticket offline. If the recording is invalid or there is no adjacent change to check, it sends zero requests. Otherwise it checks the two named heights against Opentensor and OnFinality in parallel. Each service must report Finney, a finalized height covering the child, the same block hashes and parent link, an existing subnet and the recorded bytes for the selected setting. The file stays local. The service URLs come from the program.

| Exit | JSON status | Operator action |
| --- | --- | --- |
| 0 | `confirmed` | Both archives corroborate the reported setting at both blocks. Inspect the call separately if you need a cause. |
| 1 | `conflict` | Inspect the named service, side and reason. A different supported runtime at the same hash also raises a conflict. A conflict takes priority if the other service is unavailable. |
| 2 | `incomplete` | Check for lag, missing history, an unexpected network or a decoder error. Retry before relying on the claim. |
| 2 | `invalid` or `no_boundary` | Request a valid ticket or a range with different endpoints. |

In the [saved check](docs/sn46-live-check.json) each service answered 10 requests. Checking the two blocks took 20 requests versus 62 to locate the change across 501 blocks. The smaller check covers the reported boundary only. It cannot authenticate intermediate samples, events or consensus. Run `python -m unittest -v test_verify_ticket` to see an internally consistent recording contradicted by simulated live data, a provider outage and other cases.

### One measured case

On 12 December 2026 the live capture queried 11 distinct heights across 501 blocks, with 49 Opentensor calls and 13 OnFinality calls. It took **32.73 seconds**. Replaying the **20,232-byte** attachment offline took a median **0.21 seconds** and zero RPC calls. Both reproduced the [earlier search](docs/sn46-search.json). The measurement used Python 3.11.9 on Windows and wall time including interpreter startup for one live capture and seven separate offline processes (0.14–0.36 seconds). Network latency varies. These timings cover the recorded search only. We have no measurements for support case resolution.

## Did the same setting change on other subnets?

A validator monitoring several subnets needs to decide which operators to contact. Start with one ticket that identifies an adjacent change. Supply up to 15 other netuids as comparisons. The command checks the stored field at the **same two block hashes** on every selected subnet, so a moving chain head cannot shift the comparison.

**[Read the five-subnet report](docs/sn46-impact.md)** · [Download the complete recording](docs/sn46-impact.json)

Only subnet 46 changed in this sample. Subnet 1 kept an explicit `true`, 44 and 114 kept `false`, and 80 had no explicit entry at either height. A missing override can have a runtime default. The sample establishes neither a network-wide conclusion nor a cause.

Run the first two commands offline. The third queries the two archives again.

```sh
python impact.py render docs/sn46-impact.json
python impact.py render docs/sn46-impact.json --json
python impact.py capture docs/sn46-ticket.json 1 44 80 114 > fresh.json
```

The example adds **20 RPC calls** to an existing ticket, ten per service. Each of four storage requests batches ten keys, one membership check and one setting per subnet. The original 62 calls that located the change are preserved separately inside the recording. The browser shows the published sample. Python replays both the ticket and the additional checks.

Automation can consume `rows[].netuid`, `before`, `after` and `changed` from the JSON report. For example, to list affected netuids from a recorded comparison without contacting an RPC service, run this after cloning the repository.

```python
import json
from pathlib import Path
from impact import replay_impact
from ticket import unique_object

data = Path("docs/sn46-impact.json").read_bytes()
report = replay_impact(json.loads(data, object_pairs_hook=unique_object))
print([r["netuid"] for r in report["rows"] if r["changed"]])  # [46]
```

The CLI returns 0 on a complete comparison. Treat exit 2 as inconclusive. A missing subnet, an unknown runtime, an unavailable archive or disagreement stops the entire comparison. A successful replay checks the supplied data for internal consistency. Only a fresh capture consults the archives. Share a bundle only after reviewing the original ticket, which is embedded in full.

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

### Recheck a delegated change

In the [second recording](docs/sn120-ticket.json), 17 sampled heights across 23,747 blocks narrow the search to **9,715,468 → 9,715,469**. The 80 read responses establish the recorded search and boundary. They do not include execution events. The search includes Finney runtimes 502 and 507. Both boundary blocks use 502.

The [separate execution check](docs/sn120-call.json) matches both archives. Extrinsic 19 calls `Proxy.proxy` with type `Owner`. Its inner AdminUtils call disables commit/reveal for subnet 120. The verifier requires the following events in order for that same extrinsic.

| Index | Event | What it establishes |
| --- | --- | --- |
| 191 | SubtensorModule.CommitRevealEnabled(120, false) | Subnet and new value |
| 192 | Proxy.ProxyExecuted(Ok) | Inner dispatch succeeded |
| 195 | System.ExtrinsicSuccess | Outer dispatch succeeded |

Use the same optional decoder dependency as above. The first command runs offline. The second rechecks the boundary with both archives and then compares the block body, events and parent metadata. The final command repeats the wider search.

```sh
python ticket.py render docs/sn120-ticket.json
python verify_sn46_call.py --ticket docs/sn120-ticket.json
python locate_change.py 120 CommitRevealWeightsEnabled 9710000 9733746
```

Use `--ticket` with a local file to check another direct disable or a single proxy wrapping that call with an explicit Owner type or no forced type. The decoder rejects other wrappers, missing or repeated proxy outcomes, failed inner calls, unconfirmed state and ambiguous changes. A rejected attribution leaves the recorded state evidence available. The browser attaches the published summaries only to matching examples. It never decodes events from the ticket. Independent RPC services can still share upstream data.

### Replay three runtimes

[Open subnet 3](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/workbench.html?case=3). A support engineer sees a change across a range that includes software upgrades. Did the setting flip at an upgrade? Expand **Runtime versions at sampled heights**. The search sampled versions 508, 509 and 600. Both **9,765,289** and **9,765,290** report version 600. The recorded value changed from `0x01` to `0x00` between those two blocks.

The [27,656-byte ticket](docs/sn3-ticket.json) contains 80 responses across 17 heights in a 28,731-block interval. The [independent recheck](docs/sn3-live-check.json) used 10 reads per archive to confirm the two hashes, parent link, runtime and setting. Neither operation attributes the change to a call. For that, inspect the [execution record](docs/sn3-call.json) at extrinsic 10.

| Event | Observation |
| --- | --- |
| 346 | Subnet 3 recorded commit/reveal disabled |
| 347 | `Proxy.ProxyExecuted` returned `Ok` for the inner call |
| 350 | The outer extrinsic succeeded |

The caller supplied `force_proxy_type = None`. The record preserves this as `"type": null`. The argument leaves the proxy permission class unspecified. Select **Try without event 347** and restore it. Compare this with the explicit `Owner` argument on subnet 120.

Run the first command offline. The second uses public read requests. The third also needs `scalecodec==1.3.0` and fetches the events, extrinsics and execution metadata from both archives.

```sh
python ticket.py render docs/sn3-ticket.json
python verify_ticket.py docs/sn3-ticket.json
python verify_sn46_call.py --ticket docs/sn3-ticket.json
```

[Expected offline output](docs/sn3-ticket.md) · [Runtime audit](#check-a-finney-runtime)

## How to read a result

The common height is the lower of the two finalized heads. Each peer must identify the same hash at that height before a storage query is made. The tool checks the runtime version at that hash, checks the returned block and key set, then decodes four SCALE values from `SubtensorModule`. A JSON `null` means the provider returned no explicit storage entry. A runtime-defined default can still apply.

An `agreed` result records agreement between the queried endpoints. It relies on those endpoints for finality and state, and does not verify a consensus or state-trie proof. The decoder supports Finney runtime versions 498, 502, 507, 508, 509 and 600 for these four maps. A new layout requires a decoder review. [Subtensor storage declarations](https://github.com/RaoFoundation/subtensor/blob/91ecc5cc1ee943ff2c783c0cca64ef49795f0ad8/pallets/subtensor/src/lib.rs)

## Intended use

When a support ticket arrives with two receipts, compare the snapshots offline:

```sh
python diff_receipts.py finney-1.json finney-1-9702238.json
```

The included live samples span 1,135 finalized blocks. Both providers reported the same four values at each endpoint of the interval. An empty `changes` object means those observations match; a setting may have changed and reverted between them. For a changed setting the output names its before and after values. A JSON null denotes absence of an explicit storage entry. The tool re-decodes each provider's raw bytes and checks the subnet, block heights, hashes and displayed values before comparing. Exit code 2 means the pair could not be compared. A saved receipt is an observation supplied by its author; independent verification requires fetching the pinned block again from a trusted source.

A subnet maintainer can attach a receipt to a support ticket when a miner and validator see different settings. A second operator can rerun the pinned-height query without a wallet or paid API key. An initial pilot would measure whether this reduces the time from a configuration report to a reproducible diagnosis. No pilot or adoption figures have been collected.

To recheck a receipt against the live services, run `python recheck_receipt.py finney-1.json`. Each service is queried independently. At height 9,701,103 Finney had already discarded the state (RPC 4003), while OnFinality still returned the four original values. The [two raw RPC responses](pinned-recheck-9701103.json) can be replayed in the test suite. A dashboard can distinguish a conflict (exit 1) from incomplete coverage (exit 2); both services matching returns 0.

The CLI, receipt comparison, recheck, tests and demo were developed during the December 2026 build window for the Bittensor Global Hackathon. Built with OpenAI Codex. Project owner: Quang Huy.

## Check a Finney runtime

At [block 9,731,674](layout-507.json), Opentensor and OnFinality returned identical runtime 507 metadata. The independent SCALE decoder and the built-in reader agreed on four fields for both subnets. Subnet 1 had a stored weight-setting rate limit of 100. Subnet 46 had no explicit entry for that limit. The tool preserves that distinction.

The optional audit below needs Python 3.10+ and two extra packages. Run it in a virtual environment. The usual reader and offline tests still use the standard library.

```sh
python -m pip install scalecodec==1.3.0 xxhash==3.5.0
python audit_layout.py 9731674 1
python audit_layout.py 9731674 46
python checkpoint.py 46 --left archive --height 9731674
```

Compare the first two reports with the corresponding entries in [layout-507.json](layout-507.json). Each audit checks finality and metadata on both archives, reconstructs the four keys from the V14 declarations and reads the values individually with `state_getStorage`. The last command requests the same values in a batch. Both paths trust the RPC providers. Archive retention can change.

The same audit covered subnets 1, 46 and 120 at three later heights. Each archive returned matching metadata and four matching values per subnet. We compared the individual reads against a separate batch read. Subnet 1 had an explicit rate limit of 100 at all three heights. For subnets 46 and 120 that key was absent. These observations describe the sampled heights only.

| Finney runtime | Finalized height | Saved keys, bytes and decoded values |
| --- | ---: | --- |
| 508 | 9,740,508 | [Three samples](layout-508.json) |
| 509 | 9,751,551 | [Three samples](layout-509.json) |
| 600 | 9,767,012 | [Three samples](layout-600.json) |

To repeat the runtime 600 comparison for subnet 46, use the same pinned dependencies and compare both outputs with the middle entry of [layout-600.json](layout-600.json). Substitute the other heights and subnets to check the remaining samples.

```sh
python audit_layout.py 9767012 46
python checkpoint.py 46 --left archive --right onfinality --height 9767012
```

Run `python -m unittest test_runtimes test_diff_receipts test_dispatch` and `node --test test_browser.mjs test_live.mjs` for the offline checks. They cover absent entries, explicit zero, a runtime upgrade with unchanged bytes, contradictory identities at one block, a future version and a failed inner dispatch.

For another height, repeat the audit before changing the Python and browser lists of supported runtimes. A passing audit never enables a new runtime by itself. Only these four storage maps are covered. Review any changed layout or semantics separately.

A runtime upgrade between blocks is valid. Two different versions reported for **the same block hash** are inconsistent. Replay rejects that recording. A fresh check reporting a different supported version marks a conflict even when the bytes match. An unsupported version leaves the check incomplete.
