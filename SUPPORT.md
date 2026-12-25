# Report a conflicting Finney setting

## Check a self-contained case

1. Save the JSON locally and open **Import report → Automatic**. A case from [Handoff](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/index.html#handoff) contains the raw supported settings, sender context, a replay ticket and two runtime recordings for each height. Open **Decision trail** to see which details eliminated each block.
2. From the project directory, run `python handoff.py inspect case.json` offline. An exit status of 0 includes partial matches and missing context. Read `report_status`, `matching_heights`, `complete` and `missing_context` before acting. Status 1 means conflicting context, another network, a disputed recording or no matching block. Status 2 means the operation could not be completed.
3. With permission to query the public block references, run `python handoff.py recheck case.json`. Both archives must agree on genesis, finalized coverage, both block hashes and heights, the parent link, runtime versions, all four storage maps and both complete V3 responses. A timeout leaves the comparison unresolved. A successful recheck can still have zero matching report values.

**What travels with the file.** When the stored setting is equal at adjacent heights, the ticket retains one storage source and no parent link. The attached runtime file still has two sources. When the ticket locates a change it contains storage readings and parent links from both providers. The offline summary reports only what is present. The `fresh_*` fields appear after a successful live confirmation and disappear on offline replay. No unsigned file can authenticate a sender or the time of their BTCLI run.

**Sharing.** Capture keeps only recognized raw values and a named detail’s subnet ID. Inspect the embedded ticket and runtime files, especially when someone else provided them. A browser save preserves supplied attachments. Cases referring only to the built-in examples can reopen in the desk, while the Python commands require a self-contained pair. Keep each file within 1 MiB. Store the original separately.

## Investigate a new report

If several blocks fit, open **Decision trail → What to ask next**. Each bar groups the remaining blocks by one possible answer. Read the largest segment as the maximum number that could remain after asking that question alone. A new value can rule out every saved block. Ask for the missing network even if all candidates are from Finney. A block hash may cover several subnets.

Practice using [the six-block replay](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/#replay). The exercise labels the original source to score the simulated report. Opening an investigation passes only the report fields, leaving sender context blank. Existing local cases remain in **Cases**. Use **Save results** for the exercise, or **Save case** for a particular investigation.

To check **Save results** offline, run `python ambiguity.py --check-replay finney-replay.json` from the project folder. If it reports `$.results[1].cases[1].matches[0].height`, compare the first matching height in row B of **All 3 settings**. Save a fresh export from the same release before drawing conclusions. The exercise checker accepts only the public replay format. Inspect an individual case using the desk instead.

For a BTCLI report, start in [the offline support desk](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/index.html). Try one file first. Add the original network, subnet ID and block hash only when confirmed. A conflicting subnet ID needs clarification. A partial match needs the missing settings. An unmatched report may come from a different block. Even a complete match needs an independent archive check.

For the Finney 601 → 602 transition, open [the upgrade case](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/index.html#upgrade602). In **Import report**, choose **SN 46 · 601 → 602** to test a raw export against this pair without copying the sample context. A report matching both heights still needs its original hash. Use **Automatic** for a saved case or a custom recording pair.

Use **Decision trail → Draft reply** to review the next question. Save the evidence as Markdown to keep the audit trail. To resume later, save a JSON case before closing the tab. No messages are sent automatically. Never request a seed phrase or wallet key. [The evidence library](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/library.html) contains the ticket creator and queue.

Paste the following form into a support issue. Use public block references only. Keep credentials, keys, customer logs and private account data out of the report.

> **Subnet and setting**  
> What did you expect, and what did you observe?  
> **Block range**  
> Which two finalized Finney heights bracket the disagreement?  
> **Evidence**  
> Attach one JSON ticket or provide both block hashes and readings. If the archive was unavailable, say which check could not finish.  
> **Decision needed**  
> What will you do differently once you know the stored setting at those heights?

[Open the capture tool](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/workbench.html#capture). Choose the subnet, setting and range, then select **Start search** and **Save ticket JSON**. Inspect the file before sharing it. Use the saved example if historical state is unavailable.

## If the report came from BTCLI

Keep the original export local. Ask which network and subnet the operator selected, which block they meant to inspect, and when they read it. Compare the three raw settings with a [pair of recordings](README.md#compare-a-btcli-report). If the sender lacks a block reference, leave the origin unresolved. A matching rate limit can occur with or without a stored override. Share only the minimum reviewed evidence.

If a BTCLI 11 single-setting file names another subnet, obtain the matching ticket before comparing. A full export may omit the ID. [Try both examples](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/btcli.html) without uploading a file.

## For the maintainer

Open [the local queue](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/queue.html). Select the files together, expand the decisions, and use **Save Markdown** for a short note. Keep the mapping from input numbers to issues separately. File names are hidden by default and excluded from both downloads. If another report contradicts a potential match, review the disagreement first. A separate archive check is still needed.

Save two to sixteen attachments locally. From the repository directory, pass the filenames in issue order. This example uses the four recordings included in the repository.

```sh
python review_queue.py --markdown docs/sn46-ticket.json docs/sn120-ticket.json docs/sn46-browser.json docs/sn3-ticket.json
```

[Example note](docs/queue.md) · [JSON result](docs/queue.json) · [Reproduction data](docs/queue-exercise.json)

The output uses input numbers. Keep your own list of the corresponding issue IDs. No names, file paths or free-form annotations are copied into the note. Remove `--markdown` to read the JSON report. All work stays local.

| Exit | What to do |
| --- | --- |
| 0 | Inspect any matching pairs and check the remaining cases separately. |
| 1 | Resolve a disagreement or find differing readings in a wider search. |
| 2 | Replace unreadable inputs. If the arguments were invalid, correct the command first. |

For valid arguments a bad recording is listed as `request_new_ticket`. It stays separate while other inputs are checked. Examine every row even after exit 2. The program never closes issues.

### Why a pair can be withheld

Two long searches can find the same boundary while differing at an extra height. A short search that skips that height may appear to match each one. Any suggested pair touching a conflicting recording is withheld. To reproduce this controlled example, run `python -m unittest test_review_queue.QueueTests.test_nontransitive_three_reports`.

The comparison uses a maximum of 16 files, 1 MiB per file and 120 possible pairs. Each valid input is replayed once. Files with the same parsed observation and responses are grouped as repeated attachments even if their annotations differ. Distinct files may still come from the same source.

### Make the decision

- Compare the block hashes, runtime versions and bytes for all shared heights within the same subnet and setting.
- A value absent from storage can have a runtime default. Matching observations at consecutive heights leave no intervening block. Check both against trusted history. A wider interval with matching endpoints can hide a reversal.
- Verify the selected pair with trusted archives. If both archives have discarded the state, leave independent confirmation unresolved.
- A ticket establishes no caller identity. Inspect the separate event evidence before attributing the change to a particular operation.

Run `python queue_exercise.py` to compare the full pairwise method with this queue. Each timed run includes file reads and computation in one Python process. The script alternates method order, warms up each method once and records ten runs per method. Timings depend on the computer and its load. Only the four recorded inputs are compared. The separate [operator pilot](PILOT.md) measures human outcomes.
