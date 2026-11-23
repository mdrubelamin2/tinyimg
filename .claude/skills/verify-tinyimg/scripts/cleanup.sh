#!/usr/bin/env bash
set -uo pipefail

run_dir="${1:?usage: cleanup.sh <RUN_DIR printed by launch.sh>}"
state="$run_dir/state"
[ -f "$state" ] || { echo "nothing to clean in $run_dir"; exit 0; }
pid="$(sed -n 's/^pid=//p' "$state")"
port="$(sed -n 's/^port=//p' "$state")"

kill_tree() {
  for child in $(pgrep -P "$1" 2>/dev/null); do kill_tree "$child"; done
  kill "$1" 2>/dev/null || true
}

kill_tree "$pid"
for _ in $(seq 1 20); do
  [ -z "$(lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null)" ] && break
  sleep 0.5
done

if [ -n "$(lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null)" ]; then
  echo "WARN: port $port is still in use, stop it by pid, not by name" >&2
  exit 1
fi

rm -f "$state"
echo "stopped server $pid and freed port $port, evidence kept in $run_dir/evidence"
