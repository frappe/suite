# Shared bench helpers; source this file.
export PATH="$HOME/pilot/bin:$HOME/pilot/.ci/bin:$HOME/.local/bin:$PATH"
export MYSQL_PWD=root
bench="$HOME/pilot/benches/frappe-bench"
db=(--host=127.0.0.1 --port=3306 --user=root)

# A bench that seed.sh built brings the system packages it needs; our runner image has them installed.
system() {
  [[ -f "$HOME/pilot/.ci/system.tar.zst" ]] || return 0
  sudo tar -C / --zstd -xf "$HOME/pilot/.ci/system.tar.zst" --keep-directory-symlink
  sudo ldconfig
}

start_mariadb() {
  docker run --detach --name mariadb --network host --tmpfs /var/lib/mysql:rw,size=2g \
    --env MARIADB_ROOT_PASSWORD=root --env MARIADB_ROOT_HOST=% "$1" \
    --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci \
    --innodb-flush-log-at-trx-commit=0 --sync-binlog=0 --skip-log-bin \
    --innodb-buffer-pool-size=512M --table-open-cache=4000 > /dev/null
}

wait_for_mariadb() {
  # The image runs a first server without networking while it initialises, so only TCP counts.
  printf '[client]\nskip-ssl\n' > "$HOME/.my.cnf"
  timeout 60 bash -c 'until mariadb --host=127.0.0.1 --port=3306 --user=root -e "SELECT 1" > /dev/null 2>&1; do sleep 0.2; done'
}

site_config() { jq -er "$2" "$bench/sites/$1/site_config.json"; }

merge_site_config() {
  local file="$bench/sites/$1/site_config.json" merged
  merged="$(jq --argjson extra "$2" '. + $extra' "$file")"
  printf '%s\n' "$merged" > "$file"
}

installed() { mariadb "${db[@]}" -N -e "SELECT 1 FROM \`tabInstalled Application\` WHERE app_name = '$2'" "$(site_config "$1" .db_name)" | grep -q 1; }

dump_site() {
  cp -a "$bench/sites/$1" "$2/site"
  mariadb-dump "${db[@]}" --single-transaction --hex-blob "$(site_config "$1" .db_name)" > "$2/dump.sql"
}

# restore_site <site> <dump directory>: the site gets a database of its own, so one dump serves many sites.
restore_site() {
  local name password
  name="_$(printf '%s' "$1" | sha256sum | cut -c1-16)"
  rm -rf "${bench:?}/sites/$1"
  cp -a "$2/site" "$bench/sites/$1"
  merge_site_config "$1" "$(jq -nc --arg name "$name" '{db_name: $name, db_user: $name}')"
  password="$(site_config "$1" .db_password)"
  mariadb "${db[@]}" -e "CREATE DATABASE \`$name\`; CREATE USER '$name'@'%' IDENTIFIED BY '$password'; GRANT ALL ON \`$name\`.* TO '$name'@'%';"
  mariadb "${db[@]}" "$name" < "$2/dump.sql"
}
