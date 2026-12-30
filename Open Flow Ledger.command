#!/bin/bash
# Keep the release portable. Runtime state and logs stay outside the source tree.
set -euo pipefail
umask 077
export PATH="/opt/homebrew/opt/node@22/bin:/opt/homebrew/bin:/usr/local/bin:$HOME/.docker/bin:$PATH"
cd "$(dirname "$0")"
state="$HOME/Library/Application Support/Flow Ledger"
db=flow-ledger-local
storage=(-v flow-ledger-data:/var/lib/postgresql/data)
if [[ "${1:-}" == "--verify" ]]; then
  state="${FLOW_LEDGER_TEST_DIR:?Set FLOW_LEDGER_TEST_DIR for the temporary run}"
  db=flow-ledger-check
  storage=(--rm)
fi
mkdir -p "$state"
fail() { printf '%s\n' "$*" >&2; exit 1; }
wait_for() {
  local name="$1" deadline=$((SECONDS + $2))
  shift 2
  until "$@" >/dev/null 2>&1; do
    (( SECONDS < deadline )) || fail "Could not start $name. Check $state."
    sleep 1
  done
}
get() { curl --noproxy '*' -fsS --max-time 4 "$@"; }
background() {
  node -e '
    const [log, cmd, ...args] = process.argv.slice(1);
    const fd = require("node:fs").openSync(log, "a", 0o600);
    const child = require("node:child_process").spawn(cmd, args, {
      detached: true, stdio: ["ignore", fd, fd]
    });
    child.on("error", err => {console.error(err.message); process.exitCode = 1});
    child.unref();
  ' "$@"
}

node -e 'const [major,minor]=process.versions.node.split(".").map(Number); if (major<22 || (major===22 && minor<13)) process.exit(1)' || fail "Install Node 22.13 or later."
command -v docker >/dev/null || fail "Install Docker Desktop."
export FLOW_LEDGER_PROVIDER=ollama NEXT_TELEMETRY_DISABLED=1 DEMO_CACHE=0 LOCAL_DEMO_ENTRY=1
export CURSOR_API_KEY="" GOOGLE_CLIENT_ID="" GOOGLE_CLIENT_SECRET="" SIGNUP_CODE="" VERCEL=""
unset NODE_ENV
export OLLAMA_MODEL="${FLOW_LEDGER_MODEL:-qwen3-vl:2b-instruct}"
export FLOW_LEDGER_OLLAMA_PORT="${FLOW_LEDGER_OLLAMA_PORT:-11434}"
[[ "$FLOW_LEDGER_OLLAMA_PORT" =~ ^[0-9]{1,5}$ ]] || fail "Invalid Ollama port."
[[ "$OLLAMA_MODEL" != *cloud* ]] || fail "Use a downloaded local model."
ollama_url="http://127.0.0.1:$FLOW_LEDGER_OLLAMA_PORT"
app_url=http://127.0.0.1:3107
app_ready() {
  local page
  page="$(get "$app_url/login")" || return 1
  [[ "$page" == *"Flow Ledger</title>"* && "$page" == *"Open local demo"* ]]
}
dbcli() { docker --context desktop-linux "$@"; }
if ! dbcli info >/dev/null 2>&1; then
  open -gj -a Docker
  wait_for Docker 120 dbcli info
fi
if ! dbcli container inspect "$db" >/dev/null 2>&1; then
  if [[ ! -s "$state/database" ]]; then openssl rand -hex 32 > "$state/database"; fi
  POSTGRES_PASSWORD="$(cat "$state/database")" dbcli run -d --name "$db" -p 127.0.0.1:55438:5432 \
    -e POSTGRES_PASSWORD -e POSTGRES_USER=ledger -e POSTGRES_DB=ledger \
    "${storage[@]}" postgres:16 >/dev/null
fi
[[ -s "$state/database" ]] || fail "Existing database detected. Restore the matching Flow Ledger settings folder."
if [[ "$(dbcli inspect -f '{{.State.Running}}' "$db")" != true ]]; then dbcli start "$db" >/dev/null; fi
[[ "$(dbcli port "$db" 5432/tcp)" == "127.0.0.1:55438" ]] || fail "Unexpected database port."
wait_for PostgreSQL 50 dbcli exec "$db" pg_isready -h 127.0.0.1 -U ledger -d ledger
if [[ ! -s "$state/session" ]]; then openssl rand -hex 32 > "$state/session"; fi
export SESSION_PASSWORD="$(cat "$state/session")"
export DATABASE_URL="postgresql://ledger:$(cat "$state/database")@127.0.0.1:55438/ledger"
export DATABASE_URL_UNPOOLED="$DATABASE_URL"

if ! get "$ollama_url/api/version" >/dev/null 2>&1; then
  bin="$(command -v ollama || true)"
  if [[ -x "../Local tools/Ollama/ollama" && -d "../Local tools/Ollama/models" ]]; then
    bin="../Local tools/Ollama/ollama"
    export OLLAMA_MODELS="$(cd "../Local tools/Ollama/models" && pwd)"
  fi
  [[ -x "$bin" ]] || fail "Install Ollama and download $OLLAMA_MODEL first."
  OLLAMA_HOST="127.0.0.1:$FLOW_LEDGER_OLLAMA_PORT" OLLAMA_NO_CLOUD=1 OLLAMA_NUM_PARALLEL=1 \
    background "$state/ollama.log" "$bin" serve
  wait_for Ollama 60 get "$ollama_url/api/version"
fi
get "$ollama_url/api/tags" | node -e '
  const {models} = JSON.parse(require("node:fs").readFileSync(0,"utf8"));
  if(!models.some(m=>m.name===process.env.OLLAMA_MODEL && !m.remote_host && !m.remote_model))process.exit(1);
' || fail "Download a local copy with ollama pull $OLLAMA_MODEL."
if ! app_ready 2>/dev/null; then
  if lsof -nP -iTCP:3107 -sTCP:LISTEN >/dev/null 2>&1; then fail "Another app is on port 3107."; fi
  if [[ ! -x node_modules/.bin/next ]]; then npm ci --no-fund --no-audit; fi
  node_modules/.bin/prisma generate
  node_modules/.bin/prisma migrate deploy
  npm run seed
  background "$state/web.log" "$PWD/node_modules/.bin/next" dev --hostname 127.0.0.1 --port 3107
  wait_for "Flow Ledger" 150 app_ready
fi
printf 'Flow Ledger is ready at %s/login?demo=1\n' "$app_url"
if [[ -z "${1:-}" ]]; then open "$app_url/login?demo=1"; fi
