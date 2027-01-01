#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
mkdir -p node_modules/.bin
cp "$root/wrangler.json" .

cat > terraform <<'SH'
#!/usr/bin/env bash
[[ "$1" == -chdir=infra/terraform ]] || exit 1
echo "$2" >> steps
case "$2" in
  show) echo "{\"resource_changes\":[{\"change\":{\"actions\":$ACTIONS}}]}" ;;
  output) echo '{"database":{"value":"mock"},"publisher_client_id":{"value":"mock-id"},"publisher_client_secret":{"value":"mock-secret"},"audiences":{"value":{"publisher":"mock-aud"}}}' ;;
esac
SH
cat > node_modules/.bin/wrangler <<'SH'
#!/usr/bin/env bash
set -eu
case "$1 $2" in
  'versions upload')
    jq -e '.vars.PUBLISHER_ID=="mock-id" and .vars.PUBLISHER_AUD=="mock-aud" and (tostring|contains("mock-secret")|not)' .env.deploy.json >/dev/null
    echo upload >> steps
    echo '{"type":"version-upload","version_id":"new-worker"}' > "$WRANGLER_OUTPUT_FILE_PATH"
    ;;
  'd1 migrations')
    echo migrate >> steps
    [[ "$FAIL_MIGRATION" == false ]]
    ;;
  'versions deploy') echo "$3" >> steps ;;
  'triggers deploy') echo triggers >> steps ;;
  *) exit 1 ;;
esac
SH
cat > curl <<'SH'
#!/usr/bin/env bash
case "$*" in
  */publisher/accounts) grep -q 'CF-Access-Client-Secret: mock-secret' "${3#@}" && echo '[]' ;;
  */agent/status) echo '{"revision":"tested"}' ;;
  *) echo 302 ;;
esac
SH
chmod +x terraform node_modules/.bin/wrangler curl
export PATH="$work:$PATH"
export CLOUDFLARE_API_TOKEN=test CLOUDFLARE_ACCOUNT_ID=test TF_VAR_owner=test
export TF_VAR_hostname=example.com ACCESS_TEAM=test AWS_ACCESS_KEY_ID=test AWS_SECRET_ACCESS_KEY=test
export GITHUB_SHA=tested GITHUB_STEP_SUMMARY="$work/summary"

expect_deploy() {
  local status=0
  : > steps
  bash "$root/scripts/deploy.sh" || status=$?
  test "$status" = "$1"
  test ! -e .env.deploy.json
  diff -u <(echo "$2") <(paste -sd ' ' steps)
}

export APPLY_INFRA=true APPLY_MIGRATIONS=true FAIL_MIGRATION=false
export ACTIONS='["delete","create"]'
expect_deploy 1 'init plan show'
export ACTIONS='["update"]'
FAIL_MIGRATION=true expect_deploy 1 'init plan show apply output upload migrate'
expect_deploy 0 'init plan show apply output upload migrate new-worker@100% triggers'
APPLY_INFRA=false APPLY_MIGRATIONS=false expect_deploy 0 'init output upload new-worker@100% triggers'
