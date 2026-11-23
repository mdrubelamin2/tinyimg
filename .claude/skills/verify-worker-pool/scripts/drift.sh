#!/usr/bin/env bash
set -euo pipefail

skill_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
repo_root="$(git -C "$skill_dir" rev-parse --show-toplevel)"
sync_commit="$(tr -d '[:space:]' < "$skill_dir/SYNC_COMMIT")"
files=()
while IFS= read -r line; do
  [ -n "$line" ] && files+=("$line")
done < "$skill_dir/COVERED_FILES"

cd "$repo_root"
if git diff --quiet "$sync_commit" -- "${files[@]}"; then
  echo "no drift: covered files match sync commit ${sync_commit:0:10}"
  exit 0
fi

echo "DRIFT: covered files changed since sync commit ${sync_commit:0:10}"
git diff --stat "$sync_commit" -- "${files[@]}"
echo
git diff -U2 "$sync_commit" -- "${files[@]}"
exit 1
