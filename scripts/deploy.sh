#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${CLOUDFLARE_API_TOKEN:?}" "${CLOUDFLARE_ACCOUNT_ID:?}" "${TF_VAR_owner:?}" "${TF_VAR_hostname:?}" "${ACCESS_TEAM:?}" "${AWS_ACCESS_KEY_ID:?}" "${AWS_SECRET_ACCESS_KEY:?}"
export TF_VAR_account_id="$CLOUDFLARE_ACCOUNT_ID"
export AWS_ENDPOINT_URL_S3="https://$CLOUDFLARE_ACCOUNT_ID.r2.cloudflarestorage.com"
work=$(mktemp -d)
trap 'rm -rf "$work"; rm -f .env.deploy.json' EXIT

run_with_private_log() {
  echo "$1"
  shift
  if ! "$@" >"$work/log" 2>&1; then
    echo "実行失敗。非公開の環境で同じコマンドを確認してください。" >&2
    exit 1
  fi
}
run_with_private_log init terraform -chdir=infra/terraform init -input=false -lockfile=readonly
if [[ "${APPLY_INFRA:?}" == true ]]; then
  run_with_private_log plan terraform -chdir=infra/terraform plan -input=false -lock-timeout=5m -out="$work/deploy.tfplan"
  terraform -chdir=infra/terraform show -json "$work/deploy.tfplan" |
    jq '[.resource_changes[]?.change.actions[]] | group_by(.) | map({key: first, value: length}) | from_entries' > "$work/counts"
  jq -r 'to_entries[] | "- Terraform \(.key) · \(.value)"' "$work/counts" >> "$GITHUB_STEP_SUMMARY"
  if ! jq -e 'has("delete") | not' "$work/counts" >/dev/null; then
    echo "削除または置き換えを伴うため適用を中止しました。" >&2
    exit 1
  fi
  run_with_private_log apply terraform -chdir=infra/terraform apply -input=false -lock-timeout=5m "$work/deploy.tfplan"
fi
terraform -chdir=infra/terraform output -json >"$work/outputs"
unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY TF_VAR_owner
jq --slurpfile outputs "$work/outputs" '
  $outputs[0] as $o |
  .d1_databases[0].database_id=$o.database.value |
  .routes=[{pattern:env.TF_VAR_hostname,custom_domain:true}] |
  .vars={TEAM:env.ACCESS_TEAM, OWNER_AUD:$o.audiences.value.owner, AGENT_AUD:$o.audiences.value.agent, CLIENT_ID:$o.client_id.value, PUBLISHER_AUD:$o.audiences.value.publisher, PUBLISHER_ID:$o.publisher_client_id.value, REVISION:env.GITHUB_SHA}
' wrangler.json >.env.deploy.json
wrangler=node_modules/.bin/wrangler
WRANGLER_OUTPUT_FILE_PATH="$work/upload.jsonl" run_with_private_log upload "$wrangler" versions upload --tag "$GITHUB_SHA" --config .env.deploy.json
version=$(jq -ers '[.[] | select(.type == "version-upload")][0].version_id | select(type == "string" and length > 0)' "$work/upload.jsonl")
if [[ "${APPLY_MIGRATIONS:?}" == true ]]; then
  run_with_private_log migrate "$wrangler" d1 migrations apply business-console --remote --config .env.deploy.json
fi
run_with_private_log deploy "$wrangler" versions deploy "$version@100%" --yes --config .env.deploy.json
jq '{name, workers_dev, preview_urls, routes, triggers}' .env.deploy.json > "$work/triggers.json"
run_with_private_log triggers "$wrangler" triggers deploy --config "$work/triggers.json"
unset CLOUDFLARE_API_TOKEN
jq -r '"CF-Access-Client-Id: "+.client_id.value,"CF-Access-Client-Secret: "+.client_secret.value' "$work/outputs" > "$work/headers"
jq -r '"CF-Access-Client-Id: "+.publisher_client_id.value,"CF-Access-Client-Secret: "+.publisher_client_secret.value' "$work/outputs" > "$work/publisher-headers"
for _ in {1..12}; do
  if [[ $(curl -s -o /dev/null -w '%{http_code}' "https://$TF_VAR_hostname/") == 302 ]] &&
    curl -fs -H @"$work/headers" "https://$TF_VAR_hostname/agent/status" | jq -e '.revision==env.GITHUB_SHA' >/dev/null &&
    curl -fs -H @"$work/publisher-headers" "https://$TF_VAR_hostname/publisher/accounts" | jq -e 'type=="array"' >/dev/null; then
    echo "Access と稼働中のリビジョンを確認しました"
    exit 0
  fi
  sleep 5
done
exit 1
