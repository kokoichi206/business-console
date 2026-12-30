#!/usr/bin/env bash
set -euo pipefail

detect="$(cd "$(dirname "$0")" && pwd)/deploy-changes.sh"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
git init -q
git config user.name ci
git config user.email ci@example.com
mkdir -p apps/web packages/db/migrations .github/workflows infra/terraform/tests
touch apps/web/main.tsx
git add .
git commit -qm initial
base=$(git rev-parse HEAD)

expect_changes() {
  local actual
  actual=$(bash "$detect" "$1")
  diff -u <(printf 'infrastructure=%s\nmigration=%s\nworker=%s\n' "$2" "$3" "$4") <(echo "$actual")
}

expect_changes full true true true
touch README.md infra/terraform/tests/access.tftest.hcl infra/terraform/check.sh
git add .
git commit -qm docs
expect_changes "$base" false false false

git mv apps/web/main.tsx removed.md
git commit -qm rename
expect_changes "$base" false false true

touch packages/db/migrations/0001.sql
git add .
git commit -qm migration
git commit -q --allow-empty -m retry
expect_changes "$base" false true true

for path in infra/terraform/main.tf .github/workflows/actions.lock scripts/deploy.sh; do
  base=$(git rev-parse HEAD)
  mkdir -p "$(dirname "$path")"
  touch "$path"
  git add .
  git commit -qm "$path"
  expect_changes "$base" true true true
done
