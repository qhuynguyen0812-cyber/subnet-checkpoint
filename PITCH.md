# Subnet Checkpoint

**Track 2 · Developer Tools & Infrastructure**

[Watch the 68-second demo](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/library.html#walkthrough) · [Download the case](docs/handoff-original.json) · [Repeat the archive check](README.md#reproduce-the-video-example)

**Try the support handoff.** In [Handoff](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/index.html#handoff), compare two otherwise identical reports across the Finney 601 → 602 upgrade. Without the original hash, both blocks fit. With it, only one fits. Save the case and open it on a second machine using **Import report → Automatic**. The reviewer can reproduce the decision offline, see which evidence is missing and choose whether to check both archives again.

The working hypothesis is that sharing one replayable file will reduce follow-up questions without encouraging false certainty. The [proposed pilot](PILOT.md) describes how to test that idea. The examples use simulated reports and recorded chain data. We have no field measurements of adoption or time saved.

**Why ask for a hash?** Open [report B](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/#replay). Switch between **All 3 settings** and **Tempo + subnet ID**. Both admit four blocks, yet only the first includes subnet 3. Select **Investigate this report** to see how many candidates could remain after each follow-up. The recorded answer key stays out of the investigation.

A miner says commit/reveal is on. A validator says it is off. On Finney subnet 46, both answers fit the evidence. The setting changed between blocks 9,650,156 and 9,650,157. Asking both people to run the command again today would lose that distinction.

[Open Subnet Checkpoint](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/index.html) in a browser. Select **Try subnet 46**, then **Add sample hash**. Four plausible readings narrow to three, then one. **Decision trail** shows exactly why. The example uses a simulated report and recorded Finney data.

In **Cases**, try **Conflicting subnet IDs**. Even after correcting the subnet and entering a hash, the desk says **Partial match**. Only tempo was supplied. A maintainer can draft a specific follow-up, save the evidence and reopen the investigation after receiving a reply.

[Replay the two observations](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/workbench.html#compare) · [Read the sample support note](docs/queue.md) · [Inspect the recorded bytes](docs/sn46-comparison.json)

## The first user

Start with a maintainer handling configuration reports from miners and validators. The Bittensor repositories have documented [different lists of hyperparameters](https://github.com/RaoFoundation/btcli/issues/249), [a decoding failure](https://github.com/RaoFoundation/bittensor/issues/2119) and [questions about older blocks across runtimes](https://github.com/RaoFoundation/bittensor/issues/3138). All three reports are closed. They explain why the time, runtime and raw bytes belong in a ticket. Their frequency today and the demand for this workflow remain open questions.

## What the maintainer gets

A reporter can save a JSON ticket from the browser. The support desk can replay the ticket with a runtime capture and a raw report entirely offline. It highlights conflicting fields and separates the values a runtime returns from what was explicitly stored. Another operator can replay it locally with Python 3.10 or later. The file preserves the questions sent to two archives, their responses and the link between adjacent blocks. A fresh archive check is still necessary to establish trust in a recording.

The queue reader prepares a Markdown note for a support thread or JSON for a help desk. A short search can agree with two longer searches that contradict each other at another height. The reader checks the overlap of each relevant pair and holds both suggestions in that case. A repeated attachment is identified separately. The maintainer decides whether to close a ticket.

## The same number can tell two stories

[Compare one simulated BTCLI report](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/btcli.html) with six recorded blocks. Subnet 3 explicitly stores a weight update limit of 100. Subnet 46 has no stored override at either sampled pair, yet its runtime also returns 100. Four blocks match all three reported settings. A maintainer can now explain why a block reference matters and request the missing context.

In [a reproducible experiment](README.md#which-readings-could-fit), matching tempo alone admitted 16 cross-subnet pairs across 36 comparisons. Requiring the reported subnet ID excluded all 16. Fourteen other matches within the right subnet remained. A block hash is still needed. These counts describe selected recordings and simulated reports. The [operator pilot](PILOT.md) is a proposal for measuring actual time and error rates.

## A four-file exercise

Open [the review page](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/queue.html) offline. In **Four recordings**, expand input 1 to see why a long search and a short one point to the same change. Switch to **Conflict drill**. A simulated third ticket changes the decision even though all three agree on the same two adjacent blocks. The note lets you hand off a decision without forwarding the original recordings.

Run `python queue_exercise.py` from the repository root. The [recorded trial](docs/queue-exercise.json) compares all six pairs using the two-file tool, then repeats the exercise with the queue reader. Both methods flag inputs 1 and 3 for review. One search covered 501 blocks and the other covered two. The subnet 120 and subnet 3 reports stay separate. Grouping by subnet and setting reduces the number of full file replays from twelve to four. These are measured software operations. No time savings for people have been measured.

[Inspect the proxy example](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/workbench.html?case=120#execution). Remove event 192. The state change remains visible, but identifying the delegated call now requires additional evidence.

## A runtime change can leave the setting alone

[Replay the same setting across runtimes 600 and 601](docs/sn46-upgrade-601.json) in the queue alongside the subnet 46 change. Both adjacent heights at the upgrade recorded commit/reveal as off. The queue gives those two readings a separate decision. A support engineer can check the two heights directly. A wider interval with matching endpoints still leaves a gap to investigate.

## How to reach maintainers

Offer one maintainer a free [issue template](SUPPORT.md) and ask them to test it in their existing support queue. Run [the pilot](PILOT.md) on matched cases. Compare accuracy and unresolved tickets first, then clarification messages and time to a checked answer. Abandon or simplify the template if the attachment adds work without improving the decision.

The first distribution channel is an existing repository's issue template. The second is a help desk that reads the same JSON. No hosted account, wallet or API key is needed for replay. Explore optional longer retention only if missing history repeatedly prevents resolution. No operator has enrolled yet.

The prototype covers four storage maps and seven reviewed Finney runtimes. It can isolate one change inside a range. It cannot establish that no other change occurred. An unsigned recording can be internally consistent and still be fabricated. OpenAI Codex assisted with implementation, interface design, tests and documentation.


## A recorded upgrade in one minute

Open [the subnet 46 case](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/index.html#upgrade602). The support ticket asks whether a runtime upgrade changed the weight update limit. Both settings panels show 100. Open the block detail and compare the empty override with the answer the runtime returned. The operator can now explain why the settings still match and ask for the original hash. Save the evidence, reopen the case offline and repeat the decision.

The two reports [about parameter lists](https://github.com/RaoFoundation/btcli/issues/249) and [decoding](https://github.com/RaoFoundation/bittensor/issues/2119) are historical examples. A pilot would need to measure whether the desk actually reduces repeated requests for context. No operator study has been conducted.
