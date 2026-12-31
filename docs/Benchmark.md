# Flow Ledger reliability benchmark

Synthetic local diagnoses · qwen3-vl:2b-instruct · digest `afc393e3572c07db0bc84aa460d928a16c75f3fbb9ca9e0dccc4fbd2dafb573e`

Median 42095 ms · slowest 71806 ms · total 224199 ms · 5 chat requests · largest observed model size 2616 MiB

| Case | ms | Exact quotes | Cited claims | Steps | Conflict pairs | Reported | Correct hours | Warranty follow-up | Fixes to review |
|---|---:|---:|---:|---:|---:|---:|---|---|---:|
| oak | 71806 | 13/13 | 13/13 | 3/9 | 2/3 | 2 | — | — | 1/2 |
| intake | 26956 | 3/3 | 3/3 | 3/3 | 0/0 | 0 | — | yes | 0/0 |
| updated | 42662 | 8/8 | 8/8 | 5/5 | 1/1 | 1 | yes | yes | 0/1 |
| stress | 42095 | 11/11 | 11/11 | 6/6 | 1/1 | 1 | yes | yes | 0/1 |
| updated repeat | 40680 | 9/9 | 9/9 | 5/5 | 1/1 | 1 | yes | yes | 0/2 |

## Review signals

- oak — 2 unmatched steps
- intake — no additional flags
- updated — no additional flags
- stress — 2 unmatched steps
- updated repeat — no additional flags

Steps and pairs count matched reference anchors. 0/0 means no applicable items. Exact quotations alone cannot prove a claim. Flags require human review. Model size excludes other system memory.

## Interview action recovery

Two fresh local runs used the model digest above, the same five prompts (compared verbatim), one chat call per case and unchanged scoring. The earlier table is historical. Each run used the same case order and included a repeat of the updated repair case.

| Metric | Baseline 1d5d1f9 | With recovery |
|---|---:|---:|
| Carpentry step matches | 2/9 | 6/9 |
| Repair intake | 3/3 | 3/3 |
| Updated repair | 5/5 | 5/5 |
| Stress case | 6/6 | 6/6 |
| Updated repeat | 5/5 | 5/5 |
| Overall | 21/28 | 25/28 |
| Exact source quotes | 43/43 | 46/46 |
| Expected conflicts | 5/6 | 5/6 |
| Median latency | 32.022 s | 33.072 s |
| Total diagnosis time | 172.404 s | 184.802 s |
| Largest sampled model size | 2616 MiB | 2616 MiB |

Reapplying the recovery logic to the original accepted carpentry steps also matched six anchors. Four additional matches covered price lookup, workshop handoff, rework and production start. The pass uses attributed English interview statements, keeps verbatim citations and marks additions for consultant review. It preserves model order and caps the map at twelve steps.

The scorer missed “client calls” because it expects different wording. Sending was combined with measuring, and discount authority appeared as a conflict rather than a separate action. The second run returned zero carpentry recommendations versus one before. Neither ordering nor recommendation quality is established by these step counts. The carpentry case informed development. Validate on new interviews before generalizing. One run per version cannot establish a latency trend.

To repeat, use separate clean checkouts of the baseline and this release. Follow the README setup and run `npm run --silent eval -- live` once per checkout, serially. Compare the model digests and case rows. The offline recovery regression uses a deliberately sparse model response to check source locations, revision stability and removal of obsolete evidence.
