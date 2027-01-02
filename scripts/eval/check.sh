#!/bin/bash
# bash scripts/eval/check.sh [live]   (from Flow-Ledger)
set -euo pipefail
cd "$(dirname "$0")/../.."
export FLOW_LEDGER_PROVIDER=ollama
format=""
if [[ ${1:-} == --markdown ]]; then
  format=--markdown
  shift
fi
case "${1:-offline}" in
  offline|live) ;;
  *) echo "Expected offline or live" >&2; exit 2 ;;
esac
server() {
  NODE_PATH="$PWD/node_modules/next/dist/compiled" node --conditions=react-server --import tsx "$@"
}
node --import tsx --test scripts/evaluation.test.ts scripts/unseen-eval.test.ts >&2
server --test scripts/eval/failures.ts scripts/eval/publication.ts scripts/eval/recovery.ts scripts/eval/unseen-check.ts >&2
if [[ ${1:-} == live ]]; then
  server scripts/eval/run.ts | node --import tsx scripts/eval/report.ts $format
fi
