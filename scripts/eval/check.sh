#!/bin/bash
# bash scripts/eval/check.sh [live]   (from Flow-Ledger)
set -euo pipefail
export FLOW_LEDGER_PROVIDER=ollama
server() {
  NODE_PATH="$PWD/node_modules/next/dist/compiled" node --conditions=react-server --import tsx "$@"
}
node --import tsx --test scripts/evaluation.test.ts
server --test scripts/eval/failures.ts scripts/eval/publication.ts
if [[ ${1:-} == live ]]; then
  server scripts/eval/run.ts | node --import tsx scripts/eval/report.ts
fi
