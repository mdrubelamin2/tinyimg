#!/usr/bin/env bash
set -uo pipefail

run_dir="${1:?usage: cleanup.sh <RUN_DIR printed by launch.sh>}"
state="$run_dir/state"
[ -f "$state" ] || { echo "nothing to clean in $run_dir"; exit 0; }
pid="$(sed -n 's/^pid=//p' "$state")"
port="$(sed -n 's/^port=//p' "$state")"
recorded_cmd="$(sed -n 's/^cmd=//p' "$state")"

owns_pid() {
  [ -n "$pid" ] && [ -n "$recorded_cmd" ] || return 1
  current="$(ps -o command= -p "$pid" 2>/dev/null | sed 's/[[:space:]]*$//')"
  [ -n "$current" ] && [ "$current" = "$recorded_cmd" ]
}

kill_tree() {
  for child in $(pgrep -P "$1" 2>/dev/null); do kill_tree "$child"; done
  kill "$1" 2>/dev/null || true
}

if owns_pid; then
  kill_tree "$pid"
else
  echo "pid $pid is gone or no longer runs the recorded command, not killing it" >&2
fi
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
