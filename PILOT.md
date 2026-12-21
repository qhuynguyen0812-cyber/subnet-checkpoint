# Can a second operator reproduce a setting change?

Use this exercise with a maintainer who has not seen the example. Keep the answer key below closed until scoring. The example is a practice case. Use fresh cases to measure impact.

## Give the reviewer this prompt

> Two operators disagree about commit/reveal on Finney subnet 46 between heights 9,649,900 and 9,650,400. Open [the ticket](https://qhuynguyen0812-cyber.github.io/subnet-checkpoint/workbench.html). Which adjacent blocks support each reading? Find the operation and its outcome. What changes if a parent link breaks? Which claims would still need a fresh network check?

The reviewer can download the ticket, disable the network after the page loads and open the file again. They can also run `python ticket.py render docs/sn46-ticket.json` from the repository. The ticket file alone contains no events.

## Test the handoff without sharing the ticket

Have one reviewer save a note in the browser and a second reviewer work from that text alone. Ask the second reviewer to name the two hashes, identify the evidence source and run the reproduction command if network access is available. Compare the two readings including their raw bytes. Record unavailable history separately from mismatched data.

For a negative control, stop a running check or use the altered copy. A stopped check should leave only the recorded evidence. A rejected file should leave no downloadable note. Record any mistaken claim of a fresh match as a failure. Keep this exercise separate from the original score below.

<details>
<summary>Answer key · one point per row</summary>

| Check | Expected observation |
| --- | --- |
| Setting | Enabled at 9,650,156 (0x01), disabled at 9,650,157 (0x00) |
| Scope | The search isolates one change. Its 11 sampled heights cannot rule out other changes. |
| Cause | The separate execution record connects extrinsic 12 with event 199 and success event 202. |
| Failure | The altered copy breaks OnFinality’s parent link. Restoring the original recovers the result. |
| Trust | A fabricated consistent file could pass. Check trusted archives to authenticate state and execution. |

</details>

## Triage two reports

Give the reviewer `docs/sn46-ticket.json` and `docs/sn46-browser.json` in either order. Ask if both tickets concern the same change. Request the shared heights and one reason to delay closing the case. Replace one ticket with `docs/sn120-ticket.json` and repeat. The reviewer should identify a different scope. Repeat with a damaged file and verify that no previous decision is available for download.

Count a false match as an error even if the reviewer finished quickly. Report archive checks separately from decisions based on recordings alone. The [CLI reference](README.md#compare-two-tickets-offline) describes the exit codes. Keep these practice cases out of real pilot results.

## Measure a pilot

For each new report, record one row. Use only public block references and participant codes. Exclude keys, names and private support messages. Count an unresolved case even if the archive fails.

| Case | Method | Correct checks out of 5 | Minutes to answer | Clarification messages | Archive available | Resolved |
| --- | --- | --- | --- | --- | --- | --- |
| | | | | | | |

For a comparison, use pairs of similar incidents. Alternate which reviewer gets the ticket and which gets the usual report. Do not show either reviewer the same case twice. Count time from opening the report to the first answer checked against independent data. Compare accuracy and unresolved counts before comparing median times and messages. Publish sample sizes and differences in archive availability alongside any result.

No operator measurements have been collected.
