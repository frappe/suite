#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/bench-lib.sh"
site="$1"; extra="$2"; snapshot="${3:-suite}"
from="$HOME/pilot/.ci/mariadb"
cd "$bench"
wait_for_mariadb
rm -rf "sites/$site"; cp -a "$from/$snapshot" "sites/$site"
name="$(jq -er .db_name "sites/$site/site_config.json")"
user="$(jq -er '.db_user // .db_name' "sites/$site/site_config.json")"
password="$(jq -er .db_password "sites/$site/site_config.json")"
"${db[@]}" -e "CREATE DATABASE \`$name\`; CREATE USER '$user'@'%' IDENTIFIED BY '$password'; GRANT ALL ON \`$name\`.* TO '$user'@'%';"
"${db[@]}" "$name" < "$from/$snapshot.sql"
jq --argjson extra "$extra" '. + $extra' "sites/$site/site_config.json" > /tmp/site_config.json
mv /tmp/site_config.json "sites/$site/site_config.json"
