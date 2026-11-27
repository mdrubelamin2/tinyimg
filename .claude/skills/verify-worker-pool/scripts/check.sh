#!/usr/bin/env bash
set -euo pipefail

skill_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
model_dir="$skill_dir/model"
tla_version=1.7.4
tla_sha256=936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88
cache_dir="${TINYIMG_VERIFY_CACHE:-$HOME/.cache/tinyimg-verify}"
jar="$cache_dir/tla2tools-$tla_version.jar"
work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT

ensure_jar() {
  command -v java >/dev/null || { echo "java is required (Java 11 or newer)" >&2; exit 2; }
  mkdir -p "$cache_dir"
  if [ -f "$jar" ]; then
    [ "$(shasum -a 256 "$jar" | awk '{print $1}')" = "$tla_sha256" ] && return 0
    echo "cached tla2tools.jar failed its checksum, downloading it again" >&2
    rm -f "$jar"
  fi
  local part actual
  part="$(mktemp "$cache_dir/tla2tools-$tla_version.XXXXXX")"
  if ! curl -fsSL -o "$part" "https://github.com/tlaplus/tlaplus/releases/download/v$tla_version/tla2tools.jar"; then
    rm -f "$part"
    echo "tla2tools.jar download failed" >&2
    exit 2
  fi
  actual="$(shasum -a 256 "$part" | awk '{print $1}')"
  if [ "$actual" != "$tla_sha256" ]; then
    rm -f "$part"
    echo "tla2tools.jar checksum mismatch: $actual" >&2
    exit 2
  fi
  mv "$part" "$jar"
}

run_tlc() {
  local cfg="$1" out="$2"
  (cd "$model_dir" && java -XX:+UseParallelGC -cp "$jar" tlc2.TLC -workers auto \
    -config "$cfg" -metadir "$work_dir/meta" WorkerPool.tla) >"$out" 2>&1 || true
}

outcome() {
  local out="$1" violated
  violated="$(sed -n 's/^Error: Invariant \(.*\) is violated\./\1/p' "$out" | head -1)"
  if [ -n "$violated" ]; then
    echo "violates $violated"
  elif grep -q "Model checking completed. No error has been found." "$out"; then
    echo "holds"
  else
    echo "tlc-error"
  fi
}

states() {
  sed -n 's/^\([0-9]*\) states generated, \([0-9]*\) distinct states found.*/\2 distinct states/p' "$1" | head -1
}

failures=0
expect() {
  local label="$1" cfg="$2" want="$3" out="$work_dir/out.txt" got
  run_tlc "$cfg" "$out"
  got="$(outcome "$out")"
  if [[ "$got" =~ ^($want)$ ]]; then
    printf 'ok    %-34s %s (%s)\n' "$label" "$got" "$(states "$out")"
  else
    printf 'FAIL  %-34s expected "%s", got "%s"\n' "$label" "$want" "$got"
    failures=$((failures + 1))
    sed -n '/^Error:/,$p' "$out" | head -60
  fi
}

mutated_cfg() {
  local base="$1" target="$2"
  shift 2
  cp "$model_dir/$base" "$work_dir/$target"
  for pair in "$@"; do
    sed -i.bak "s/^    ${pair%%=*} = .*/    ${pair%%=*} = ${pair#*=}/" "$work_dir/$target"
  done
}

baseline() {
  echo "== baseline: the properties must hold"
  expect "limit 2" baseline-limit2.cfg holds
  expect "limit 1" baseline-limit1.cfg holds
  expect "limit changes at runtime" baseline-changing-limit.cfg holds
}

mutations() {
  echo "== mutations: each broken variant must be caught"
  mutated_cfg baseline-limit2.cfg m1.cfg MutStartAtLimit=TRUE
  expect "pump uses <= instead of <" "$work_dir/m1.cfg" "violates RunningWithinLimit"
  mutated_cfg baseline-limit2.cfg m2.cfg MutNoStaleGuard=TRUE
  expect "stale-result guard removed" "$work_dir/m2.cfg" "violates NoDeliveryAfterCancel"
  mutated_cfg baseline-limit2.cfg m3.cfg MutGuardByKey=TRUE
  expect "stale-result guard checks the key, not the run" "$work_dir/m3.cfg" "violates NoDeliveryAfterCancel"
  mutated_cfg baseline-limit1.cfg m4.cfg MutNoPumpAfterCancel=TRUE
  expect "no pump after cancel" "$work_dir/m4.cfg" "violates NoStrandedWork"
  mutated_cfg baseline-changing-limit.cfg m5.cfg MutNoPumpAfterSetLimit=TRUE
  expect "no pump after the limit is raised" "$work_dir/m5.cfg" "violates NoStrandedWork"
  mutated_cfg baseline-limit2.cfg m6.cfg MutReleaseTwice=TRUE
  expect "worker released twice" "$work_dir/m6.cfg" "violates WorkerAccounting"
  mutated_cfg baseline-limit2.cfg m7.cfg MutNoSupersede=TRUE
  expect "same key submitted twice runs both" "$work_dir/m7.cfg" "violates (ActiveRegistered|RunningWithinLimit)"
  mutated_cfg baseline-limit2.cfg m8.cfg MutCallbackInTry=TRUE
  expect "result callback inside the error handler's try" "$work_dir/m8.cfg" "violates NoDoubleDelivery"
}

mirror() {
  echo "== mirror: baseline runs with your overrides ($*)"
  for base in baseline-limit2.cfg baseline-limit1.cfg baseline-changing-limit.cfg; do
    mutated_cfg "$base" "mirror-$base" "$@"
    expect "$base with $*" "$work_dir/mirror-$base" holds
  done
}

trace() {
  local out="$work_dir/out.txt"
  run_tlc "$1" "$out"
  sed -n '/^Error:/,$p' "$out"
}

ensure_jar
case "${1:-baseline}" in
  baseline) baseline ;;
  mutations) mutations ;;
  all) baseline; mutations ;;
  trace) trace "${2:?usage: check.sh trace <cfg file name inside model/>}" ;;
  mirror) shift; mirror "$@" ;;
  *) echo "usage: check.sh [baseline|mutations|all|trace <cfg>|mirror Const=Value...]" >&2; exit 2 ;;
esac
exit "$failures"
