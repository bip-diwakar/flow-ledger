# Verification and limitations

## Reproduce the checks

Run from the project root after installing the locked dependencies. The regular tests use synthetic examples. The offline server tests substitute database and provider responses.

```sh
npm test
bash scripts/eval/check.sh
npx next typegen
npx tsc --noEmit --incremental false
npm run lint
npm run build
```

With a local Ollama server and the downloaded default model, run `bash scripts/eval/check.sh live`. It processes five cases serially and prints one JSON record per run followed by a consistency summary. Save output separately to preserve the [baseline](../scripts/eval/baseline.json). The command also runs the offline checks first. Three scorer tests overlap with `npm test`.

## Local model evaluation

The [cases](../scripts/eval/cases.ts) cover Oak & Joint, a bicycle repair intake, an update with a mechanic’s interview, a stress case and a repeat of the update. The stress case includes a duplicate interview, a 600-row log and an irrelevant instruction. The scenarios were used during development. A separate unseen evaluation is still needed.

| Same five runs on an 8 GB M1 Mac | Earlier pipeline | Revised pipeline |
|---|---:|---:|
| Expected actions with matching source locations | 15/28 | 22/28 |
| Expected disagreement pairs detected | 3/6 | 5/6 |
| Reported pairs outside the reference | 4 | 0 |
| Proposed fixes flagged by the scorer | 10/10 | 1/6 |
| Mean local diagnosis time | 24.9 s | 30.8 s |
| Peak sampled Ollama model size | 2,616 MiB | 2,616 MiB |

Both runs used `qwen3-vl:2b-instruct`. [Revised scores](../scripts/eval/revised.json) use the recorded live timings and model sizes. The final filters were replayed on those responses with identical prompts. Model size excludes other processes and does not measure total memory pressure. Timings cover local diagnosis before database writes and enrichment.

The [scorer](../scripts/eval/score.ts) checks predefined phrases and evidence locations. It cannot judge full meaning, actor assignment or chronology. Unmatched pairs require review. The revised pipeline surfaced the rare certificate record but missed much of the carpentry workflow. It found 3/9 expected carpentry steps and 2/3 disagreements. Human review remains essential.

## Subsequent offline hardening

- **Conflict-change and pre-approval review:** `versionDiff` now names removed disagreement topics, `conflictReview` flags replaced conflict sets even when the total count stays unchanged, and `approvalReadiness` summarizes unverified steps, open conflicts, prior regressions and assumptions directly on consultant drafts.
- **Grounded rework-loop and bottleneck recovery:** `actionRecovery` links cited repeat actions back to earlier matching steps with `isLoopBack: true` while preserving graph connectivity (`assertConnected`), prevents rework steps from being deduplicated against initial passes, and recovers up to two evidence-cited review priorities when a small local model returns none.
- **Held-out unseen clinic evaluation:** `scripts/eval/unseen.ts`, `scripts/unseen-eval.test.ts` and `scripts/eval/unseen-check.ts` validate evidence sampling, instruction filtering, wait-time conflict pairing, rework-loop recovery and grounded priorities on a synthetic dental-clinic intake workflow outside the carpentry and bike-repair cases.
- **Report attribution, export safety and CI:** printable, PDF and Markdown reports use role-attributed account labels (`accountLabels`) and Flow Ledger terminology consistently, export filenames normalize accents and strip unsafe characters (`exportSlug`), and `.github/workflows/ci.yml` runs the full offline suite, typecheck, lint and build on push and pull requests.

## Performance and interface checks

In a focused benchmark, checking 40 quotes against 10,000 synthetic spreadsheet rows took a median 155.8 ms before per-diagnosis caching and 16.6 ms after it. Five timed samples per implementation returned identical matches. This measures citation lookup only. [Regression tests](../scripts/performance.test.ts) cover location precedence, source isolation and split quotes.

Browser checks with disposable PostgreSQL data covered keyboard map selection, the upload dialog at 1280 and 390 pixels, focus return, static report semantics and the team board. The release screenshots show the synthetic approved v2. The following earlier walkthrough records a different build and is retained for comparison.

## Historical walkthrough · 14 December 2026

The release was exercised in a separate Mac test directory using Chrome, a disposable PostgreSQL 16 container and a dedicated Ollama process on loopback port 11435. Normal launches use port 11434. The original database and hosted deployment were outside the test. The browser opened the same demo URL as the launcher. Finder itself was not automated.

### Workflow

| Step | Check | Result |
|---|---|---|
| Start | Run the launcher with a fresh local database. Check the existing six migrations and the Oak & Joint seed. | Passed |
| Access | Visit a private workspace without a session and request its consultant package. Then open the local demo. | Login redirect and HTTP 401 for the package. Demo opens approved v2. |
| Review | Open the four sections, history and an earlier version. Use Enter on a map step, then zoom, fit and reset. | Passed in Chrome. Checked desktop and 390-pixel layouts. |
| Evidence | Add a synthetic text file describing a missing wall width, a follow-up call and a corrected spreadsheet entry. | Four sources became five. The app generated a new Ollama draft. |
| Chat | Ask which measurements are missing and who checks them. | Streamed reply from the local model. Check its interpretation against the interviews. |
| Approval | Open the client link in a separate browser context while v3 is a draft. Approve v3 in the consultant window. | Client page and PDF stayed at v2 until approval and then switched to v3. |
| Client | Start the guided walkthrough and ask who checks the quote. | Step navigation and streamed report Q&A passed. |
| Export | Download PDF, client ZIP, consultant ZIP with one transcript, PNG, SVG and BPMN. | PDF text extracted. Both ZIPs passed integrity checks. Only the consultant ZIP contained the selected transcript. SVG and BPMN parsed as XML. PNG signature checked. |
| Engineering | Run Next type generation, TypeScript, ESLint, tests and a production build. | Passed, including 21 regression tests. |

### What the tests uncovered

A refresh could report an interrupted analysis after 20 seconds even though the draft was saved. The release now uses the database start time and a conditional update for abandoned jobs. The Mac default unloads the model after each turn to reduce memory pressure. Slow responses can still occur.

In one run the model produced eight cited steps in 37 seconds but missed all three previous conflicts. It also suggested measuring from a photo. That advice needs human review. The draft review now flags both a lower conflict count and replaced conflict topics compared with the previous version, linking directly to the prior conflicts tab. The approval in this test exercised publishing on synthetic data only.

The final clean-install run started Docker Desktop, installed locked dependencies and generated v3 in 40 seconds. The model reported one conflict compared with three in the prior version, with eight cited steps and two priorities. The lower-count warning appeared before approval. Both chat routes streamed live replies. The client and consultant archives passed integrity and content checks again.

### Limits

- Testing covered demo access and unauthenticated boundaries, not all account flows, browser permissions or enterprise access controls.
- No live Google account, Cursor API, external website, wearable, recorder, external coding assistant or third-party deployment was used. The optional connectors were inspected in source. Microphone and audible playback quality were not assessed.
- Localhost links require the running Mac. Browser voice services and optional network integrations have separate data paths.
- Dependency installation produced ESLint peer warnings. Prisma 6 warns about the package configuration format ahead of Prisma 7. A development-mode Next.js instant UI validator also logged an authentication redirect during the anonymous route check. The protected route redirected and the production build passed.
