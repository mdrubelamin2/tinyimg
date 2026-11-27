#!/usr/bin/env bash
set -euo pipefail

mode="${1:-dev}"
case "$mode" in dev | prod) ;; *) echo "usage: launch.sh [dev|prod]" >&2; exit 2 ;; esac

skill_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
repo_root="$(git -C "$skill_dir" rev-parse --show-toplevel)"
run_root="${TINYIMG_VERIFY_ROOT:-${TMPDIR:-/tmp}/tinyimg-verify}"
run_dir="$run_root/$(date +%Y%m%d-%H%M%S)-$$"
mkdir -p "$run_dir/evidence"

log="$run_dir/evidence/server-$mode.log"
cd "$repo_root"

kill_tree() {
  for child in $(pgrep -P "$1" 2>/dev/null); do kill_tree "$child"; done
  kill "$1" 2>/dev/null || true
}

if [ "$mode" = prod ]; then
  CI=true bun run build >"$run_dir/evidence/build.log" 2>&1 || {
    echo "build failed, see $run_dir/evidence/build.log" >&2
    tail -15 "$run_dir/evidence/build.log" >&2
    exit 1
  }
fi

tree_pids() {
  echo "$1"
  for child in $(pgrep -P "$1" 2>/dev/null); do tree_pids "$child"; done
}
owns_port() {
  local listener
  for listener in $(lsof -nP -iTCP:"$1" -sTCP:LISTEN -t 2>/dev/null); do
    tree_pids "$server_pid" | grep -qx "$listener" && return 0
  done
  return 1
}

server_pid=""
stop_on_failure() {
  status=$?
  if [ "$status" -ne 0 ] && [ -n "$server_pid" ]; then
    kill_tree "$server_pid"
    echo "launch failed, server stopped, evidence kept in $run_dir/evidence" >&2
  fi
}
trap stop_on_failure EXIT

start_server() {
  port="$(bun -e 'const s = Bun.serve({ port: 0, fetch: () => new Response("") }); console.log(s.port); s.stop(true)')"
  base_url="http://127.0.0.1:$port"
  if [ "$mode" = prod ]; then
    CI=true nohup bun run preview --port "$port" --strictPort --host 127.0.0.1 >"$log" 2>&1 &
  else
    CI=true PORT="$port" nohup bun run dev >"$log" 2>&1 &
  fi
  server_pid=$!
  {
    echo "pid=$server_pid"
    echo "port=$port"
    echo "mode=$mode"
    echo "base_url=$base_url"
    echo "head=$(git rev-parse HEAD)"
    echo "dirty=$(git status --porcelain -- src package.json vite.config.ts | wc -l | tr -d ' ')"
  } >"$run_dir/state"
}

max_tries="${TINYIMG_LAUNCH_TRIES:-3}"
ready=0
for attempt in $(seq 1 "$max_tries"); do
  start_server
  early_exit=0
  for _ in $(seq 1 90); do
    if ! kill -0 "$server_pid" 2>/dev/null; then
      early_exit=1
      break
    fi
    if [ "$(curl -s -o /dev/null -w '%{http_code}' "$base_url/")" = 200 ] && owns_port "$port"; then
      ready=1
      break
    fi
    sleep 1
  done
  [ "$ready" = 1 ] && break
  if [ "$early_exit" = 1 ]; then
    echo "server exited early on port $port (attempt $attempt of $max_tries), see $log" >&2
    tail -15 "$log" >&2
    server_pid=""
    continue
  fi
  echo "server not ready after 90s, see $log" >&2
  exit 1
done
[ "$ready" = 1 ] || exit 1
echo "cmd=$(ps -o command= -p "$server_pid" | sed 's/[[:space:]]*$//')" >>"$run_dir/state"

bun "$skill_dir/scripts/drive.mjs" --base "$base_url" --feature warm --out "$run_dir/evidence" >/dev/null

trap - EXIT

echo "RUN_DIR=$run_dir"
echo "BASE_URL=$base_url"
