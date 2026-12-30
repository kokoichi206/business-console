#!/usr/bin/env bash
set -euo pipefail

# 直前の push だけでは、失敗やキャンセルで未配信になった変更を取りこぼす。
base=${1:?Use full or a successful deployment SHA}
infrastructure=false
migration=false
worker=false
if [[ "$base" == full ]] || ! git merge-base --is-ancestor "$base" HEAD; then
  infrastructure=true
  migration=true
  worker=true
else
  paths=$(mktemp)
  trap 'rm -f "$paths"' EXIT
  git diff --no-renames --name-only -z "$base" HEAD > "$paths"
  while IFS= read -r -d '' file; do
    case "$file" in
      *.md|infra/terraform/tests/*|infra/terraform/check.sh|scripts/test-*.sh) ;;
      infra/terraform/*|.tool-versions|.node-version|.github/actions/*|.github/workflows/deploy.yml|.github/workflows/actions.lock|scripts/deploy*.sh|wrangler.json)
        infrastructure=true
        migration=true
        worker=true
        ;;
      packages/db/migrations/*|package.json|package-lock.json)
        migration=true
        worker=true
        ;;
      apps/web/*|apps/api/*|packages/*|tsconfig*.json) worker=true ;;
    esac
  done < "$paths"
fi
echo "infrastructure=$infrastructure"
echo "migration=$migration"
echo "worker=$worker"
