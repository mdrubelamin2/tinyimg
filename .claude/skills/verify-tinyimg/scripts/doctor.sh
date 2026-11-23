#!/usr/bin/env bash
set -uo pipefail

run_dir="${1:?usage: doctor.sh <RUN_DIR printed by launch.sh>}"
state="$run_dir/state"
[ -f "$state" ] || { echo "BAD: no state file in $run_dir, launch first"; exit 1; }
get() { sed -n "s/^$1=//p" "$state"; }

pid="$(get pid)"
port="$(get port)"
mode="$(get mode)"
base_url="$(get base_url)"
launched_head="$(get head)"

descendants() {
  echo "$1"
  for child in $(pgrep -P "$1" 2>/dev/null); do descendants "$child"; done
}

kill -0 "$pid" 2>/dev/null || { echo "BAD: server process $pid is not running"; exit 1; }

owners="$(lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null | sort -u)"
[ -n "$owners" ] || { echo "BAD: nothing is listening on port $port"; exit 1; }
ours="$(descendants "$pid")"
for owner in $owners; do
  echo "$ours" | grep -qx "$owner" || { echo "BAD: port $port is owned by pid $owner, not by this run"; exit 1; }
done

status="$(curl -s -o /dev/null -w '%{http_code}' "$base_url/")"
[ "$status" = 200 ] || { echo "BAD: $base_url returned HTTP $status"; exit 1; }
curl -s "$base_url/" | grep -qi "<title>TinyIMG" || { echo "BAD: page title is not TinyIMG"; exit 1; }

if [ "$mode" = prod ]; then
  type="$(curl -sI "$base_url/sw.js" | tr -d '\r' | sed -n 's/^[Cc]ontent-[Tt]ype: //p')"
  case "$type" in *javascript*) ;; *) echo "BAD: /sw.js is served as '$type', the production build is not being served"; exit 1 ;; esac
fi

repo_root="$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)"
current_head="$(git -C "$repo_root" rev-parse HEAD)"
if [ "$mode" = prod ] && [ "$current_head" != "$launched_head" ]; then
  echo "WARN: HEAD moved since launch (${launched_head:0:10} to ${current_head:0:10}), the production build is stale"
fi

echo "OK: $mode server pid $pid owns port $port, $base_url serves TinyIMG"
