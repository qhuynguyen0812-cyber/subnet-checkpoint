# Subnet Checkpoint

[Try a two-block handoff](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/#handoff) · [Download the offline desk](docs/index.html) · [Watch the 68-second demo](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/library.html#walkthrough) · [Read the pitch](PITCH.md)

A Bittensor maintainer receives a report saying that commit/reveal is off, the weight update limit is 100 and tempo is 360. Those three values fit **four of six saved Finney blocks across two subnets**. What should the maintainer ask for before diagnosing a fault?

[Open the support desk](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/index.html) · [Explore recorded evidence](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/library.html) · [Repeat the 108 comparisons](#which-readings-could-fit) · [Read the operator guide](SUPPORT.md)

### Decide what to ask first

[Replay the six reports](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/#replay) or choose **Guide → Replay all 108 checks** offline. Start with row **B** and **All 3 settings**. Four blocks match, including D on a different subnet. Switch to **Tempo + subnet ID**. Four blocks still fit, but now D drops out and A fits. A count alone hides that tradeoff.

Return to **All 3 settings**, choose **Investigate this report** and select **What to ask next**. The desk sees the raw report without the answer key. A subnet ID would leave at most three of the four candidates. A matching original block hash would leave one in this set. Each question starts from the same four blocks. An answer outside the set can leave zero. Verify network and subnet with the sender even when the candidates agree.

**Save results** exports the 18 simulated reports and matching block references for all three modes. It excludes local investigations. **Save case** in Investigation exports an individual case.

Save the results file beside `ambiguity.py` in the same release. From that folder, run this command offline with Python 3.10 or later.

```sh
python ambiguity.py --check-replay finney-replay.json
```

Python replays the six local readings from their tickets and runtime files. It compares the source labels, reports, ordered matches and totals, including cases that share the same count. Exit 0 means all 108 comparisons agree, 1 identifies the first difference by zero-based field path, and 2 indicates a read or parsing failure. JSON object key order and spacing can change. No data leaves the machine. A successful check cannot establish who made a recording or verify an archive. See the [pilot plan](PILOT.md) for questions that need real operators.

### Investigate a report

Open the downloaded `docs/index.html` in a recent browser. The page embeds the Finney recordings, font files, comparison logic and five simulated reports. The fifth carries two separate recordings. It works offline without an account or browser extension.

1. Start with **Unlabeled export**. Select a dim block to see why it was excluded. Compare the reported value, the runtime answer and the stored override.
2. Select **Try subnet 46** to supply the sample network and subnet. Three candidates remain. **Add sample hash** narrows them to block 9,650,157.
3. Select **Decision trail** below the table to inspect each filter. Open **Draft reply** to see what the maintainer can say and what still needs independent verification.
4. Open **Cases → Conflicting subnet IDs**. The report names subnet 3 and the note says 46. **Use subnet 3** and **Add sample hash** leave one candidate, but the report only contains tempo. The desk asks for the other two settings.

5. Open [Finney 601 → 602](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/index.html#upgrade602) from Cases. Both blocks return the same settings. Select block 9,781,144. The stored rate limit is absent and the runtime returns 100. **Add sample hash** isolates that block. The upgrade pair stays separate from the six reference blocks used in the experiment.

Both guided buttons insert simulated context. They are unavailable on imported reports. A match concerns only the supplied values and context among the selected recordings. No recording is authenticated by this page.

### Hand a case to another operator

Open [Handoff](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/index.html#handoff). Switch between **Reference height only** and **Original hash supplied**. Both examples use the same simulated values and the same pair of recorded Finney blocks. The original hash excludes the parent. Save either example and reopen it with **Import report → Automatic**. The saved case carries its own evidence and works offline.

For your own report, select **My report** and fill in the public block details. Save the supported BTCLI JSON as `report.json` beside `handoff.py`. The page builds a command for you to review. It never executes it. Use Python 3.10 or later from this directory. The following three commands create a case, inspect it offline, and independently check the two blocks online.

```sh
python handoff.py capture 46 --report report.json --height 9781144 -o case.json
python handoff.py inspect case.json
python handoff.py recheck case.json
```

Use `--latest` for the highest common finalized reference, or `--original-hash` with the sender’s original Finney hash when the sender confirms the network and subnet. A reference height alone never fills in the sender’s context. Use `--example` instead of `--report report.json` for a simulated report. Choose a new output name each time.

The two online commands ask Opentensor and OnFinality for public data. They never transmit the report, command paths or attached files. The lookups reveal the selected blocks and subnet. Inspect and the browser make no network calls. Review the file contents before sharing. Read [what a case can establish](SUPPORT.md#check-a-self-contained-case).

### Reproduce the video example

The [captioned demo](docs/subnet-checkpoint.mp4) uses AI narration, a simulated support request and recorded Finney data. The [transcript and chapters](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/library.html#walkthrough) cover two separate comparisons. The first narrows six reference blocks to 9,650,157. The second uses the 601 → 602 pair on subnet 46.

From the repository root, compare [reference only](docs/handoff-height.json) with [original hash supplied](docs/handoff-original.json). The first two commands run offline. The last sends public block and subnet queries to Opentensor and OnFinality.

```sh
python handoff.py inspect docs/handoff-height.json
python handoff.py inspect docs/handoff-original.json
python handoff.py recheck docs/handoff-original.json
```

The first case leaves both blocks in play. In the second only 9,781,144 matches the hash. On 24 December 2026 UTC a [separate check](docs/handoff-recheck.json) read each archive 13 times and confirmed the pair and its parent link. A replay checks internal consistency. A fresh archive read checks chain data. Neither identifies the author of a report. Availability and latency can change.

### Bring your own case

Choose **Import report** and paste a raw BTCLI report or select one JSON file. **Automatic** uses the original six blocks for a plain report. To compare a raw report against the two upgrade blocks, choose **SN 46 · 601 → 602** before importing. The desk leaves sender context blank on a new import. Use **Automatic** to reopen a case with its saved context and attachments. To use your own two-block evidence, drop a report, a matching `ticket.py` ticket and a `runtime_view.py` capture together. Order does not matter. The reader accepts UTF-8 JSON up to 1 MiB per file. See [capture instructions](#use-your-own-btcli-output) for raw export formats. A local comparison never queries a node.

Use **Edit context** to supply only the details the reporter can confirm. Leave unknowns blank. **Draft reply** prepares text for review. **Save evidence** exports a Markdown note with the supplied and missing fields, reasons for exclusions and full hashes. No message is sent. **Save case → Case (.json)** saves the supported report fields, context and any custom evidence pair. The 1 MiB limit also applies to the saved case. Larger cases can still export Markdown. Review the original recordings before sharing.

**Import report** also reopens a single case file. The desk replays the evidence and computes a fresh result. It never loads a saved decision. A case without attachments uses the six built-in readings from the version that opens it. Keep a copy of this version for reproducibility. There is room for 20 imported cases per tab. Save important cases before reloading or closing the tab.

### Build and check

All three static tools are prebuilt. The desk includes original SVG graphics and [Geist and Geist Mono](ui/fonts/sources.json) under the [SIL Open Font License](ui/fonts/OFL.txt). Python 3.10+ and Node.js 22+ run the offline suites. To check the HTML bundles, supply esbuild 0.28.2.

```sh
python -B -m unittest discover
node --test "test_*.mjs"
python -B build_desk.py --esbuild /path/to/esbuild --check
python -B build_queue.py --esbuild /path/to/esbuild --check
python -B build_runtime.py --esbuild /path/to/esbuild --check
```

For a standalone handout without a relative library link, run `python -B build_desk.py --esbuild /path/to/esbuild --standalone desk.html`. The full package includes the evidence library and the older tools.

### Trace the original evidence

The optional workbench uses modules and needs HTTP. To open it locally, run `python -m http.server 8000 --bind 127.0.0.1 --directory docs` from the project folder and visit [the local library](http://127.0.0.1:8000/library.html). Stop the server with Ctrl+C. The support desk, queue and BTCLI comparison also work directly from disk.

The Python tools can ask two public archives about the same finalized block on Finney and record the returned bytes. All RPC methods in this project are read-only. Connecting to an archive is a separate, explicit step.

**Reproduce a change on subnet 46.** [Open the recorded ticket](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/workbench.html) to see commit/reveal turn off at block **9,650,157**. The search sampled 11 heights across 501 blocks. [Extrinsic 12 and events 199 and 202](docs/sn46-call.json) identify the successful call. The 62 recorded RPC responses let a teammate inspect the search offline. A fresh network read is still needed to authenticate the data.

**Did a delegated call actually succeed?** [Open subnet 120](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/workbench.html?case=120#execution). The outer transaction and its inner call have separate results. Select **Try without event 192**. The recorded setting still changes, but the workbench withdraws attribution. Restore the event to see why. [Repeat both checks](#which-call-changed-the-setting).

**Did commit/reveal switch off at an upgrade?** [Replay subnet 3](#replay-three-runtimes). The search crossed three runtime versions. Both adjacent blocks used version 600.

**What changed at runtime 601?** [Open two consecutive blocks on subnet 46](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/workbench.html?case=upgrade). The runtime changed. Commit/reveal stayed explicitly disabled at both heights. [Check the evidence](#check-consecutive-readings).

**Did the v602 upgrade change those three settings?** [Open the recorded pair](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/workbench.html?case=upgrade602). The two blocks are consecutive. Each archive returned 360 for tempo, 100 for the weight update limit and false for commit/reveal. The separate [parent-link check](docs/sn46-upgrade-602-check.json) records the two hashes and 20 read requests. An [offline case](docs/sn46-case-602.json) includes a simulated report with both original files.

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

## Compare a BTCLI report

A support message says “commit/reveal off, weight update limit 100, tempo 360.” Which subnet did the sender check? [Open the offline comparison](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/btcli.html) from the downloaded folder and expand **All three values match 4 of 6 example blocks**. The same report fits two subnets and three runtime versions. Ask the sender for the network, subnet and a block hash before diagnosing a disagreement.

| Recorded pair | Commit/reveal | How to read the limit of 100 |
| --- | --- | --- |
| [Subnet 46](docs/sn46-ticket.json) · 9,650,156–157 · v498 | On → off | No explicit value in either storage read. [V3 returns 100](docs/btcli/sn46-runtime.json) at both heights. |
| [Subnet 3](docs/sn3-ticket.json) · 9,765,289–290 · v600 | On → off | Both blocks store 100. [V3 returns 100](docs/btcli/sn3-runtime.json) at each. |
| [Subnet 46](docs/sn46-upgrade-601.json) · 9,773,891–892 · v600 → v601 | Off at both heights | The version changes while the stored override stays absent. [V3 returns 100](docs/btcli/upgrade-runtime.json) twice. |

Select **Use earlier values** to match two of six blocks. **Change the rate limit** sets it to 101, which matches none. **Remove report** shows only recorded data. The examples generate simulated BTCLI rows from the saved values and label them in the interface and download. The six-block comparison is illustrative. The saved JSON covers only the selected pair.

### Which readings could fit?

Run `python ambiguity.py` offline or inspect the [saved comparisons](docs/btcli/ambiguity.json). For each of the six recorded readings we simulated three reports and compared each report with all six readings. Each row below covers 36 ordered comparisons. A match on another subnet means the values fit even though the report came from a different example.

| Report | Matching readings, including the source | Matches on another subnet | Other matches on the same subnet |
| --- | ---: | ---: | ---: |
| Tempo alone | 36 | 16 | 14 |
| Three raw settings | 20 | 8 | 6 |
| Tempo with the reported subnet ID | 20 | 0 | 14 |

The last row uses the ID supplied by a single-setting report. The reader refuses mismatched subnet IDs before comparing values. All six simulated reports in each row could still fit multiple blocks. A reported ID can itself be wrong. Request a network, a subnet and a block hash, then check them against a trusted archive. The set is deliberately small and contains overlapping settings. We have no estimates of incident frequency or operator time saved.

Run `python -m unittest test_ambiguity` to compare the report reader with a separate enumeration of every matching subnet and block hash.

### Repeat the comparison with Python

Run the following commands from the unpacked folder. They read local data and require only Python 3.10 or later.

```sh
python runtime_view.py compare docs/sn46-ticket.json docs/btcli/sn46-runtime.json --simulate later
python runtime_view.py compare docs/sn3-ticket.json docs/btcli/sn3-runtime.json --simulate earlier
python runtime_view.py compare docs/sn46-upgrade-601.json docs/btcli/upgrade-runtime.json --simulate later
```

Read `matching_heights` for the selected pair. The expected lists are `[9650157]`, `[9765289]` and `[9773891, 9773892]`. Omit `--simulate` to inspect the ticket and V3 data alone. An empty match list with `cli_origin: not_supplied` means no report was supplied.

### Inspect runtime 602

At heights 9,781,143 and 9,781,144 the recorded spec changed from 601 to 602. The overrides for the weight update limit were absent at both heights. A caller sees 100 from the V3 runtime. A missing stored override must stay distinct from a stored zero.

```sh
python ticket.py render docs/sn46-upgrade-602.json
python runtime_view.py compare docs/sn46-upgrade-602.json docs/btcli/upgrade602-runtime.json --simulate later
python -B -m unittest test_finney602
node --test test_finney602.mjs
```

The first command exits with code `1` because the replay found equal endpoints. The output distinguishes adjacent matching values from an inconclusive gap. Code `0` means a change was located. Code `2` indicates an input or replay error. The runtime comparison command uses its own exit codes.

Expected matching heights are `[9781143, 9781144]`. To request a fresh archive check, explicitly run `python verify_ticket.py --adjacent docs/sn46-upgrade-602.json`. This last command uses two remote providers. [Release notes](https://github.com/RaoFoundation/subtensor/releases/tag/v602) describe the proposed version. The recorded block responses provide the version for the two observed hashes.

### Why keep a reproduction?

[BTCLI #249](https://github.com/RaoFoundation/btcli/issues/249) documented differences between lists of available settings. [Bittensor #2119](https://github.com/RaoFoundation/bittensor/issues/2119) reported a decoding error while retrieving subnet settings. Both issues are closed. They motivate recording the network, subnet, runtime and block with a report. They do not establish current failure rates or adoption.

A [compatibility check](docs/btcli/sdk-11.3.17.json) used ten selected functions from the [11.3.17 wheel](https://pypi.org/project/bittensor/11.3.17/) and a separate SCALE decoder. For ten Finney blocks it compared three effective settings from two providers and exercised 40 JSON exports, one listing and three individual settings per block. Python and JavaScript agreed on the selected fields and matching heights. This included an additional [ticket](docs/btcli/recheck-ticket.json) and [runtime recording](docs/btcli/recheck-runtime.json) outside the guided exercises. This offline check uses a recorded transport and stand-ins for presentation helpers. A full installed command, extra CLI storage lookups and command-line argument handling remain untested.

### Use your own BTCLI output

For [Bittensor 11.3.16](https://pypi.org/project/bittensor/11.3.16/), choose a full listing or a single parameter. The first two commands query Finney. The last command compares the exported detail with local evidence. A current value may differ from a historical reading.

```sh
btcli subnets hyperparameters 46 --network finney --json > report.json
btcli subnets hyperparameters 46 --network finney --name tempo --json > tempo.json
python runtime_view.py compare docs/sn46-ticket.json docs/btcli/sn46-runtime.json --cli tempo.json
```

A v11 listing is a flat mapping of raw settings. The detail includes `name`, `value` and `netuid`. [BTCLI 9.23.2](https://pypi.org/project/bittensor-cli/9.23.2/) exports arrays with `btcli sudo get --network finney --netuid 46 --json-output`. We checked v11 output shapes with selected SDK functions and archived replies. We have not run a full v11 command end to end.

Use UTF-8. In Windows PowerShell 5.1 use `| Set-Content -Encoding utf8 -Path report.json` in place of `> report.json`. In the browser, open one BTCLI file with a ticket already selected. To switch pairs, open a ticket and its V3 recording together. Optionally include a report as the third file. Each file must fit within 1 MiB. A rejected report disables export. Choose a valid report to try again.

The reader compares raw `value` fields for `tempo` (u16), `weights_rate_limit` (u64) and `commit_reveal_weights_enabled` (boolean). It ignores normalized display values. A partial report can match on the fields supplied. Check `complete` before interpreting a match. Large u64 values above the JavaScript safe integer limit are written as decimal strings in the result. File paths, descriptions and other BTCLI fields are omitted.

| Exit | What to check |
| --- | --- |
| 0 | The comparison ran. Check the reported fields and matching heights. Zero matches is a valid result. |
| 1 | An explicitly stored value differs from V3. Inspect the bytes and repeat the reads before using any match. |
| 2 | The inputs could not be compared. Check the file types, block pair, raw field types and recording consistency. |

### Recheck the source

The two V3 response queues contain four recorded `SubnetInfoRuntimeApi_get_subnet_hyperparams_v3` calls per pair. Each provider must return the same bytes for a given block. The ticket supplies the storage data. A located change includes two storage sources and parent checks. The upgrade example contains one storage source and consecutive heights. Inspect [the separate upgrade check](docs/sn46-upgrade-check.json) for its independent readings.

All offline reports say `recordings_authenticated: false`. The BTCLI array has no block reference. Its origin stays unknown even if all three values match. A fresh V3 capture uses two public archives and checks the network, height, hash, parent and runtime. The output preserves the V3 calls. Recheck the ticket separately for storage verification. The following two commands need network access and may fail if historical state has been pruned.

```sh
python runtime_view.py capture docs/sn46-ticket.json > fresh-v3.json
python verify_ticket.py docs/sn46-ticket.json
```

The bundled page works without installation. To check the build, run `python build_runtime.py --esbuild /path/to/esbuild --check` with esbuild 0.28.2. Run `python -m unittest test_runtime_view` and `node --test test_runtime_view.mjs` for local tests. The Node suite requires Node 22+ and Python and compares all three cases against the command line.

## Review a support queue offline

Open [the queue](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/queue.html) in a browser after downloading it. One file contains the reader, five public recordings and a synthetic exercise. It works with the network disabled. **Four recordings** shows why inputs 1 and 3 belong together. Choose **Conflict drill** to see two proposed matches held back when the longer recordings disagree at block 13. This drill uses invented values for practice.

Choose **600 → 601** to compare an earlier change against an upgrade with matching storage at consecutive heights. No other block fits between the two readings. A gap between matching endpoints still needs investigation. A conflict takes priority over both decisions.

For your own reports choose **Open local files**, or drop 2 to 16 JSON tickets together. Each file may be up to 1 MiB. Expand a row for the next step. **Show filenames** is local and optional. **Clear queue** removes the current review. The browser saves a smaller `queue-note-1` report in Markdown or JSON with input numbers, affected heights and decisions. Filenames, hashes, storage readings, annotations and response queues are excluded. Check the exported subnet and heights before sharing. The Python `queue-1` report below keeps hashes and selected storage bytes for detailed analysis.

The standalone page is included. To rebuild it locally with Python 3.10+ and esbuild 0.28.2, use `python build_queue.py --esbuild /path/to/esbuild`. Add `--check` to compare without writing. See `ui/` for the interface and `docs/review-queue.mjs` for the reader. Run `node --test test_queue.mjs` with Python and Node 22+ to compare both implementations.

[Use the issue template](SUPPORT.md) to try a four-ticket queue. Two recordings describe the same transition on subnet 46. The other two concern different subnets. Paste the resulting Markdown into a support thread after checking it. Remove `--markdown` for JSON.

```sh
python review_queue.py --markdown docs/sn46-ticket.json docs/sn120-ticket.json docs/sn46-browser.json docs/sn3-ticket.json
```

The reader replays each input once and compares shared observations within the same subnet and setting. It withholds a proposed link if a third recording contradicts either report. [Inspect the example](docs/queue.md) or run `python queue_exercise.py` to check the results against all six pairs.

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
| 1 | `inconclusive` | At least one search has equal endpoints. To locate a flip, choose endpoints with different values. |
| 2 | No JSON | A file could not be replayed. Inspect each with `python ticket.py render`. |

The reader reconstructs both searches before it compares results. Each file is limited to 1 MiB. The portable report uses safe integer heights, preserves the selected setting as hex bytes or null, and leaves out file paths, annotations, response queues and unrelated settings. It checks every shared sample in scope, even outside the final pair. Conflicting samples take precedence over matching pairs or equal endpoints. Reusing a single block hash at two heights also counts as a conflict. Unsampled heights remain unknown.

These are unsigned recordings. Two identical files can pass. An offline match cannot establish independent sources, chain finality or the cause of the change. Run `python verify_ticket.py docs/sn46-ticket.json` for fresh reads of the pair. Execution events require a separate check.

Run `python -m unittest test_compare_tickets` and `node --test test_compare.mjs` to compare the two implementations across real and synthetic cases. The latter requires Python and Node 22+.

## Try it

[Audit the supported layouts](#check-a-finney-runtime) · [Compare three runtime 602 samples](layout-602.json)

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

Matching endpoints leave any intervening blocks unresolved. Only Opentensor is queried during that search. Consecutive heights have no gap. The workbench offers a separate two-archive check for that pair. Missing historical state, an unsupported runtime, a provider conflict or a broken parent link stops capture. If browser access fails, expand **Run this search with Python**. The sample event trace appears only when both hashes and the setting match the separately decoded case.

### Hand the case to the next operator

[Preview the operator note](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/workbench.html#handoff) and select **Save note**. The local text file identifies the subnet and setting, preserves the two hashes and exact bytes, and gives the next reviewer a command to repeat the search. No filename, annotations, raw responses or wallet details are included.

1. Start offline after loading the example. The note says **Recording only**. Matching values separated by a gap can hide a change and a reversal. The workbench flags this uncertainty.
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

[Watch the 68-second investigation](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/library.html#walkthrough) · [Run the operator exercise](PILOT.md) · [Read the pitch](PITCH.md)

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

Both commands return 0 for a located change, 1 for matching endpoints and 2 for unavailable or inconsistent evidence. Capture writes a JSON recording for cases 0 and 1. Render writes Markdown to standard output. Keep the recording under 1 MiB.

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

The [recorded search](docs/sn46-search.json) sampled 11 distinct heights across a range of 501. It narrowed the range on the Opentensor archive, then checked both final blocks with OnFinality and verified the parent link on both services. It locates one change even when a setting toggles several times. Finding the first change would require additional observations. Equal endpoint values produce `equal_endpoints` (exit 1), which leaves any unsampled heights undetermined. An unavailable block or a disagreement returns exit 2.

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

### Check consecutive readings

The [upgrade recording](docs/sn46-upgrade-601.json) contains nine replies from Opentensor. At 9,773,891 and 9,773,892 the stored commit/reveal value is `0x00` on subnet 46. Replay alone checks consistency. For a separate check select **Check both archives** in the workbench or use the second command below.

```sh
python ticket.py render docs/sn46-upgrade-601.json
python verify_ticket.py --adjacent docs/sn46-upgrade-601.json
```

The first command exits 1 because it locates no change. The second compares both heights, both runtimes, the parent link, subnet existence and the selected bytes with Opentensor and OnFinality. See the [saved comparison](docs/sn46-upgrade-check.json). Both archives matched in 20 requests. The result `equal_adjacent` describes this pair of stored values. It says nothing about intermediate execution within a block or the effective value of a missing entry. A runtime can change a default.

The flag is opt-in. Without it matching endpoints still yield `no_boundary`. Endpoints separated by a gap remain inconclusive with or without the flag and trigger no new requests.

## Replay three runtimes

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

An `agreed` result records agreement between the queried endpoints. It relies on those endpoints for finality and state, and does not verify a consensus or state-trie proof. The decoder supports Finney runtime versions 498, 502, 507, 508, 509, 600, 601 and 602 for these four maps. A new layout requires a decoder review. [Subtensor storage declarations](https://github.com/RaoFoundation/subtensor/blob/91ecc5cc1ee943ff2c783c0cca64ef49795f0ad8/pallets/subtensor/src/lib.rs)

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

The same audit covered subnets 1, 46 and 120 at four later heights. Each archive returned matching metadata and four matching values per subnet. We compared the individual reads against a separate batch read. Subnet 1 had an explicit rate limit of 100 at all four heights. For subnets 46 and 120 that key was absent. These observations describe the sampled heights only.

| Finney runtime | Finalized height | Saved keys, bytes and decoded values |
| --- | ---: | --- |
| 508 | 9,740,508 | [Three samples](layout-508.json) |
| 509 | 9,751,551 | [Three samples](layout-509.json) |
| 600 | 9,767,012 | [Three samples](layout-600.json) |
| 601 | 9,775,392 | [Three samples](layout-601.json) |
| 602 | 9,782,791 | [Three samples](layout-602.json) |

To repeat the runtime 602 comparison for subnet 46, use the same pinned dependencies and compare both outputs with the middle entry of [layout-602.json](layout-602.json). Substitute the other heights and subnets to check the remaining samples.

```sh
python audit_layout.py 9782791 46
python checkpoint.py 46 --left archive --right onfinality --height 9782791
```

Run `python -m unittest test_runtimes test_diff_receipts test_dispatch test_upgrade` and `node --test test_browser.mjs test_live.mjs test_upgrade.mjs` for the offline checks. They cover absent entries, explicit zero, a runtime upgrade with unchanged bytes, contradictory identities at one block, a future version and a failed inner dispatch.

For another height, repeat the audit before changing the Python and browser lists of supported runtimes. A passing audit never enables a new runtime by itself. Only these four storage maps are covered. Review any changed layout or semantics separately.

A runtime upgrade between blocks is valid. Two different versions reported for **the same block hash** are inconsistent. Replay rejects that recording. A fresh check reporting a different supported version marks a conflict even when the bytes match. An unsupported version leaves the check incomplete.
