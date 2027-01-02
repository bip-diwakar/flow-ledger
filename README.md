# Flow Ledger

**A local AI workspace for consultants investigating how a business actually works.**

A workshop owner says quotes go out the day measurements are taken. The office reports three to five days from the first call. Are they timing the same part of the job? Flow Ledger puts both accounts beside the records so a consultant can check the dates, find the delay and decide what to fix first.

Built from Team A1’s **Said & Done**, winner of the Aylon challenge at the STG’26 hackathon in Bragança. Bip Diwakar adapted the team project for local use on a Mac. [Team credits and contributions](docs/Provenance.md)

![Oak and Joint demo comparing the owner’s account with office, workshop and spreadsheet evidence](docs/accounts.png)

## Two-minute demo

After [starting the app](#start-on-a-mac), open [Oak & Joint Carpentry](http://127.0.0.1:3107/login?demo=1). This fictional case includes two prepared versions. You can explore them without waiting for a model response.

1. In **Conflicting accounts**, open **Review evidence** under **Quote turnaround**. Compare the request, measurement and sent dates in the [quote log](demo/sources/quotes.txt).
2. In **Overview & process map**, choose **Fit**, then **Rework loops**. Trace the return visit when a sketch and a quote disagree. Inspect the supporting interview.
3. In **Automation triage**, check why collecting complete measurements comes before automating quotes. Compare v1 with v2, then return to approved v2.
4. Open **Share** to see the client’s view. For a live test, use **Add material → Paste text** with a synthetic note. Check the draft against the evidence. The client continues to see the last approval.

![Approved example with three swimlanes and two rework loops](docs/workspace.png)

## Engineering overview

| Stage | Implementation |
|---|---|
| Capture | Next.js and TypeScript handle interviews, notes and files. [Extraction](src/lib/extract.ts) prepares source text. Prisma stores sources and versions in PostgreSQL. |
| Diagnose | [Evidence sampling](src/lib/localEvidence.ts) selects numbered records. [Local diagnosis](src/lib/localDiagnosis.ts) combines structured Ollama output with checks for conflicting accounts. |
| Review | [Citation matching](src/lib/lines.ts) locates quotes in the named source. [Version comparison](src/lib/versionDiff.ts) records changes. [Review checks](src/lib/review.ts) prevent stale edits from overwriting newer work. |
| Deliver | [Snapshot filtering](src/lib/snapshot.ts) scopes published evidence. A consultant can share an approved report, export diagrams and files, or prepare a [development brief](src/lib/handoff.ts). |

**Prototype limits.** The prepared map illustrates branches and rework. Local drafts start from a small model outline and add source-linked action, rework-loop and bottleneck recovery where cited. In five measured synthetic runs with action recovery, the pipeline matched 25 of 28 expected step-and-source pairs, including 6 of 9 for the carpentry case (up from 22/28 and 3/9 earlier). A matched quote still needs human interpretation. [Measured benchmark](docs/Benchmark.md) · [Results, trade-offs and reproduction steps](docs/Verification.md)

## Start on a Mac

Double-click **Open Flow Ledger.command**. The first launch installs locked dependencies, prepares a dedicated PostgreSQL database and opens the fictional Oak & Joint Carpentry example. Subsequent launches reuse the database. The launcher leaves the original hackathon checkout alone.

Requirements

- Node.js 22.13 or later with npm, Docker Desktop for Mac and a downloaded Ollama model.
- The default model is `qwen3-vl:2b-instruct`. Install it with `ollama pull qwen3-vl:2b-instruct` if needed. The launcher can also reuse the existing sibling `Local tools/Ollama` installation on this Mac. Model files are never part of the release.
- The initial dependency install and any missing Docker image or model downloads need internet access. No paid model account is required.
- The launcher uses the Docker Desktop context `desktop-linux`. Its PostgreSQL 16 container is `flow-ledger-local`, bound to `127.0.0.1:55438`. The named volume is `flow-ledger-data`. Settings and logs live in `~/Library/Application Support/Flow Ledger`. Protect that folder. It holds generated local credentials and logs can contain local link tokens.

Open [the demo](http://127.0.0.1:3107/login?demo=1) or [sign in](http://127.0.0.1:3107/login). The demo button grants workspace access without a password on an enabled development instance. Keep the demo bound to loopback and use synthetic data. This prototype shares workspaces among signed-in users. Client links work on this Mac while the server is running. Anyone who can reach the server and has a link can view that approved report.

## Manual setup

For a separate local PostgreSQL database, copy `.env.example` to an ignored `.env`. Set both database URLs to your own local database, generate a random session secret of at least 32 characters and set `LOCAL_DEMO_ENTRY=1` only for an isolated local demo. Start Ollama on port 11434. The launcher manages its own configuration independently of manual setup.

```sh
npm ci
npx prisma migrate deploy
npm run seed
npm run dev
```

The seed inserts Oak & Joint only when missing. It never resets an existing workspace. The supplied versions are examples, not timed model runs. Use Add material to generate a fresh draft.

## Everyday workflow

1. Open a client and select a version. The overview shows the process map and how many steps have verified citations.
2. Open a step to inspect its sources. Compare conflicting accounts, then review priorities. Use the evidence tab to inspect history and manage the client.
3. Add an interview, document, spreadsheet or note. Analysis begins automatically. Verify the draft and questions before approval.
4. Use Chat for questions or a preview of proposed edits. Threads are stored in that browser for the current client and user.
5. Approve the version, then open Share. The client sees the latest approved snapshot. The consultant export lets you opt into individual source files. Client archives omit raw transcripts.

### Engineering handoff

Under **Start building**, a new assistant key is tied to one approved version. Full source text requires explicit opt-in. Replace older unscoped keys. The downloadable Build Kit includes full snapshot sources, so review the files before sharing it with another person or service.

## Runtime boundaries

The default provider is Ollama on loopback. A failed model call does not switch to a paid API. Chat can give a labelled guided answer. Failed diagnoses remain reviewable as errors with a retry option. The small model samples evidence and builds a linear draft. Check exceptions, disagreements, durations and meaning yourself. Verbatim matching only checks that the cited text exists.

The launcher blanks Google and Cursor credentials. Manual hosted AI requires explicit `FLOW_LEDGER_PROVIDER=cursor` and your own Cursor key. The optional Google import uses your own OAuth application. Website briefs fetch the entered website. Voice recognition depends on browser and operating-system services and may use their network services. Keep to text for a local-only walkthrough. External coding assistants and automations are optional. Text masking does not remove all identifying information or document metadata.

The local model unloads after each turn to limit memory use. Set `OLLAMA_KEEP_WARM=1` to keep it loaded for two minutes on machines with more free memory. Choose a different installed local model for the launcher with `FLOW_LEDGER_MODEL`.

## Maintenance

```sh
npm test
bash scripts/eval/check.sh
npx next typegen
npx tsc --noEmit
npm run lint
npm run build
```

For the optional live benchmark, run `bash scripts/eval/check.sh live` with Ollama running. The build does not migrate a database. The production server uses normal sign-in. See [verification](docs/Verification.md) for a reproducible walkthrough.

## Credits and origin

Flow Ledger is a local edition of **Said & Done**, originally built by Team A1 for Aylon’s STG’26 hackathon challenge in Bragança. Team A1 included Bip Diwakar, Ekaterine Kopaliani, Yanish Shrestha and Ali Zein. The application is based on the team implementation. The release reorganizes it for local use and adapts Bip’s earlier workspace design. [Provenance and changes](docs/Provenance.md) separates the team baseline, Mac changes and this release.

## AI reliability checks

[Measured benchmark](docs/Benchmark.md) · [Earlier evaluation notes](docs/Verification.md)

Use Node 22.13+ and run `npm ci` in a fresh checkout. No database, credentials or application server required.

- `npm run eval` runs offline scoring, simulated transport failures, publication checks and a held-out synthetic clinic intake domain (`scripts/eval/unseen.ts`). The client Q&A test intercepts the model request and checks that two synthetic tokens select separate approved summaries. Private consultant chat, transcript text and internal resolution notes must stay outside the prompt and guided reply. An invalid token must return 404. This tests route logic with simulated storage and transport, not production access controls.
- `.github/workflows/ci.yml` runs `npm test`, `npm run eval`, Next type generation, `tsc --noEmit`, `eslint` and `next build` on every push to `main` and pull request.
- For the measured configuration use Node 22.22.2, Ollama 0.40.21 and a locally installed `qwen3-vl:2b-instruct` on loopback port 11434. Compare the digest against the report. With Ollama running, use `npm run --silent eval -- live > benchmark-local.md`. Test logs go to stderr. Keep the generated report local. For JSON lines use `bash scripts/eval/check.sh live` instead. Each live invocation performs five sequential diagnoses. No automatic downloads. A failed test or incomplete run exits nonzero. Quality scores are observations, not pass thresholds.
- Oak is the development example. The synthetic bike repair cases test incomplete intake, a new opposing account, duplicate documents, an instruction embedded in a 600-line stress case and a repeat of the update. The two updates use the same intake diagnosis. Keep reference labels in `scripts/eval/score.ts` out of model prompts. Repeated observations are correlated.

### Reading the results

The initial run, before [interview action recovery](docs/Benchmark.md#interview-action-recovery), matched 44/44 quotes by source, line and exact substring. It matched 22/28 expected step anchors and 5/6 expected opposing source pairs, counting the repeat. Oak alone missed six step anchors and one pair. Review the original evidence before acting. A matching quote can still support a different claim. Unmatched steps can be valid paraphrases.

Numeric checks require the manager's two hours and mechanic's eight hours on the correct sides of the repair dispute. The unknown warranty owner should prompt a question. Additional flags scan for novel numeric hour values, planted instruction terms, duplicate conflicts and recommendations outside the expected evidence. These narrow checks cannot detect every hallucination. Latency includes local diagnosis and parsing. Model size samples come from Ollama every second and may miss peaks. Compare repeated runs under similar machine load.
