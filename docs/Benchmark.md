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
