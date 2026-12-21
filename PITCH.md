# Subnet Checkpoint

**Track 2 · Developer Tools & Infrastructure**

A miner reports that subnet 1 has one weight-setting interval. A validator sees another. Before they change a configuration, they need to establish which network, block and runtime each observed. Subnet Checkpoint records those facts alongside the raw settings from two Finney RPC services. A teammate can replay the receipt from a support ticket without a wallet or API key.

## One ticket, two checks

[Replay the recorded subnet 46 case](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/workbench.html). Commit/reveal changed from enabled to disabled at block 9,650,157. Choose **Try an altered copy**, read the parent-link error and restore the original. The replay can detect this inconsistency even after an archive stops serving historical state. Choose **Check both archives** to compare the two blocks directly with Opentensor and OnFinality. The panel separates a disagreement from an unavailable source. The Python verifier can repeat the check independently.

## When two reports may be duplicates

Two operators can query different intervals and still find the same change. A file-by-file diff would show 62 replies against 35. [Compare the two real subnet 46 recordings](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/workbench.html#compare) to see the matching blocks and bytes. The comparison replays both searches offline, checks all shared heights and returns a compact JSON decision for a help desk. Any conflict keeps the case open. A match is a candidate for review, never an automatic closure.

## Why a successful transaction can be misleading

[Inspect a second recorded change](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/workbench.html?case=120#execution). On subnet 120 a proxy submitted the change. Its outer success event alone cannot tell a support engineer whether the delegated call worked. The verifier checks the subnet change at event 191, the proxy result at 192 and the outer result at 195. All three must agree on extrinsic 19. The [reproduction](README.md#recheck-a-delegated-change) includes the ticket and an independent two-archive check. Select **Try without event 192** in the demo. The setting still changes, but attribution is withheld until the proxy result is restored.

## A change across three runtimes

[Replay subnet 3](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/workbench.html?case=3). Across 28,731 blocks, 17 probes sampled three runtime versions. Both sides of the change used version 600. The [archive check](docs/sn3-live-check.json) confirmed the pair in 20 calls. [Extrinsic 10](docs/sn3-call.json) submitted the change through a proxy with no forced type. Event 347 confirms that the inner call succeeded. Its permission class remains unspecified. A maintainer can [repeat the check](README.md#replay-three-runtimes) from the saved recording and public archives.

## Start with a report, leave with evidence

A second operator can now [create a ticket in the browser](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/workbench.html#capture) using just a subnet, a setting and two finalized heights. For a short live test, set the start to **9650156** and the end to **9650157**. Choose **Start search**, then **Save ticket JSON**. Reopen the file offline or give it to a teammate running Python.

The [browser recording](docs/sn46-browser.json) took 35 archive reads. Python independently replayed both provider queues and reproduced the same two block hashes as the [501-block search](docs/sn46-ticket.json). If both endpoints match, the tool reports an inconclusive result. A timeout or disagreement produces no ticket.

## What a reviewer can reproduce

Run `python -m unittest -v` for the offline checks. Then run `python checkpoint.py 1` for the current state. To see what happens when historical coverage differs, run `python recheck_receipt.py finney-1.json`. The [recorded recheck](pinned-recheck-9701103.json) shows one provider had discarded the state and the other still served it. Future availability depends on each provider's retention policy.

At block 9,701,103, we also decoded the runtime's published metadata with scalecodec, derived the four storage keys from it, and read each key individually from the archival provider. Both the stored bytes and the decoded values matched the original receipt from both endpoints. The [comparison](layout-check-9701103.json) includes the block hash, metadata digest and per-key results. This is an independent check of the decoder for that runtime. Both checks still trust the RPC providers for chain data.

A support ticket can also give a wide block range. For subnet 46, the search sampled 11 heights between 9,649,900 and 9,650,400 and located a commit/reveal change between parent and child. Both services confirmed the two final observations. The browser ties the two hashes to a separately decoded call. Both archives identify extrinsic 12 and events 199 and 202. The [62-second walkthrough](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/#walkthrough) shows the search, evidence and failed replay. [Reproduce the search](README.md#find-the-block-where-a-setting-changed) · [Inspect all 11 observations](docs/sn46-search.json)

## Getting it into operators' hands

The first users are subnet maintainers fielding configuration tickets. The proposed pilot is to invite one maintainer to add a receipt attachment to their issue template. For each relevant ticket, record whether a second operator can reproduce the observation, how many clarification messages they send, and whether archival data is still available. Compare those results with earlier tickets from that maintainer before proposing broader adoption. No operator has enrolled in this pilot yet. The [exercise and scoring sheet](PILOT.md) are ready for a dry run.

For the recorded change, live capture took 32.73 seconds and made 62 RPC requests. Seven offline replays took a median of 0.21 seconds, including Python startup. This measures the cost of repeating a search. The pilot measures whether faster replay helps people resolve a report.

The CLI and its saved JSON receipts can run inside an existing support workflow at no service charge. If maintainers need longer retention, the next step is to test demand for an optional scheduled archive. The prototype currently checks four storage items on runtimes 498, 502, 507, 508, 509 and 600. The [layout audits](README.md#check-a-finney-runtime) derive the keys independently and compare 11 subnet samples across four versions with both archives. It requires review of the storage layout before accepting a new runtime.
