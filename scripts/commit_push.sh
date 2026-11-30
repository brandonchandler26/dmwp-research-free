#!/usr/bin/env bash
# Commit whatever changed under data/ (or the paths given) and push, surviving races with other robot runs.
# Exits non-zero only if the data could not be pushed after all retries — which then fails the run and raises an alert.
set -u
MSG="$1"; shift || true
PATHS="${*:-data}"
git config user.name "dmwp-data-robot"
git config user.email "actions@users.noreply.github.com"
git add $PATHS
git diff --cached --quiet && { echo "nothing to commit"; exit 0; }
git commit -q -m "$MSG"
for i in 1 2 3 4 5 6 7 8; do
  if git pull -q --rebase -X theirs origin "${GITHUB_REF_NAME:-main}" && git push -q origin HEAD; then echo "pushed (try $i)"; exit 0; fi
  git rebase --abort 2>/dev/null || true
  sleep $((i * 4 + RANDOM % 5))
done
echo "::error::could not push data after 8 tries"; exit 1
