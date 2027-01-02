#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
terraform fmt -check -recursive

# 本番の backend 初期化情報とローカルの tfvars をテストに持ち込まない。
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp .terraform.lock.hcl ./*.tf "$work/"
mkdir "$work/tests"
cp tests/*.tftest.hcl "$work/tests/"
terraform -chdir="$work" init -backend=false -input=false -lockfile=readonly
terraform -chdir="$work" validate
terraform -chdir="$work" test

mkdir "$work/traffic-sync"
cp traffic-sync/.terraform.lock.hcl traffic-sync/*.tf "$work/traffic-sync/"
terraform -chdir="$work/traffic-sync" init -backend=false -input=false -lockfile=readonly
terraform -chdir="$work/traffic-sync" validate
mkdir "$work/bi"
cp bi/.terraform.lock.hcl bi/*.tf "$work/bi/"
terraform -chdir="$work/bi" init -backend=false -input=false -lockfile=readonly
terraform -chdir="$work/bi" validate
mkdir "$work/social"
cp social/.terraform.lock.hcl social/*.tf "$work/social/"
terraform -chdir="$work/social" init -backend=false -input=false -lockfile=readonly
terraform -chdir="$work/social" validate
