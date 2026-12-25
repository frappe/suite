# Shared bench helpers; source this file.
export PATH="$HOME/pilot/bin:$HOME/pilot/.ci/bin:$HOME/.local/bin:$PATH"
export MYSQL_PWD=root
bench="$HOME/pilot/benches/frappe-bench"
if [[ -d "$HOME/pilot/.ci/browsers" ]]; then export PLAYWRIGHT_BROWSERS_PATH="$HOME/pilot/.ci/browsers"; fi
db=(--host=127.0.0.1 --port=3306 --user=root)

# A bench that seed.sh built brings the system packages it needs; our runner image has them installed.
system() {
  [[ -f "$HOME/pilot/.ci/system.tar.zst" ]] || return 0
  sudo tar -C / --zstd -xf "$HOME/pilot/.ci/system.tar.zst" --keep-directory-symlink
  sudo ldconfig
}

# The server out of its image, with a data directory made once: a thirtieth of the image to download, and no first start.
# Our runner image has it, and other jobs keep it in the cache.
mariadb_files="$HOME/pilot/.ci/mariadb"
[[ -d "$mariadb_files" ]] || mariadb_files="$HOME/.cache/mariadb"
unpack_mariadb() {
  mkdir -p "$1/lib" "$1/share"
  mariadb-install-db --user=mysql --datadir="$1/data" --auth-root-authentication-method=normal --skip-test-db --innodb-log-file-size=48M >&2
  cp /usr/sbin/mariadbd "$1/"
  ldd /usr/sbin/mariadbd | grep -o "/[^ ]*" | xargs cp -L -t "$1/lib"
  cp -r /usr/share/mysql/english /usr/share/mysql/charsets "$1/share/"
}
pack_mariadb() {
  rm -rf "$mariadb_files"; mkdir -p "$mariadb_files"
  docker run --rm --entrypoint bash "$1" -c "$(declare -f unpack_mariadb); set -e; unpack_mariadb /out; tar -C /out -cf - ." \
    | tar -C "$mariadb_files" --no-same-owner -xf -
}

# start_mariadb <image> [data directory to start from]
start_mariadb() {
  local data="$RUNNER_TEMP/mysql" from="${2:-}"
  [[ -x "$mariadb_files/mariadbd" ]] || pack_mariadb "$1"
  mkdir -p "$RUNNER_TEMP/bench-logs"
  [[ -d "$from" ]] || from="$mariadb_files/data"
  [[ -d "$data" ]] || cp -r --sparse=always "$from" "$data"
  cat > "$data.sql" <<'SQL'
DROP USER IF EXISTS root@'127.0.0.1', root@'::1';
GRANT ALL ON *.* TO root@'%' IDENTIFIED BY 'root' WITH GRANT OPTION;
SQL
  "$mariadb_files"/lib/ld-linux-* --library-path "$mariadb_files/lib" "$mariadb_files/mariadbd" --no-defaults \
    --datadir="$data" --socket="$data.sock" --pid-file="$data.pid" --init-file="$data.sql" --port=3306 --skip-name-resolve \
    --lc-messages-dir="$mariadb_files/share" --character-sets-dir="$mariadb_files/share/charsets" \
    --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci \
    --innodb-log-file-size=48M --innodb-flush-log-at-trx-commit=0 --innodb-flush-method=nosync --sync-binlog=0 --skip-log-bin \
    --innodb-buffer-pool-size=512M --table-open-cache=4000 > "$RUNNER_TEMP/bench-logs/mariadb.log" 2>&1 &
}

wait_for_mariadb() {
  printf '[client]\nskip-ssl\n' > "$HOME/.my.cnf"
  timeout 60 bash -c 'until mariadb --host=127.0.0.1 --port=3306 --user=root -e "SELECT 1" > /dev/null 2>&1; do sleep 0.2; done'
}

# Have every Python process of the bench record what the tests run, where the job asks for that.
record_impact() {
  [[ -n "${IMPACT_DIR:-}" ]] || return 0
  mkdir -p "$IMPACT_DIR"
  local packages
  packages="$("$bench/env/bin/python" -c 'import site; print(site.getsitepackages()[0])')"
  printf '%s\nimport ci_impact\n' "$GITHUB_WORKSPACE/.github/scripts/ci/impact" > "$packages/ci_impact.pth"
}

site_config() { jq -er "$2" "$bench/sites/$1/site_config.json"; }

merge_site_config() {
  local file="$bench/sites/$1/site_config.json" merged
  merged="$(jq --argjson extra "$2" '. + $extra' "$file")"
  printf '%s\n' "$merged" > "$file"
}

# save_snapshot <path under sites>...: keep those and the whole database for a later job.
save_snapshot() {
  local path
  mariadb-admin "${db[@]}" shutdown
  while [[ -e "$RUNNER_TEMP/mysql.pid" ]]; do sleep 0.1; done
  rm -rf "$snapshot"; mkdir -p "$snapshot/sites"
  for path in "$@"; do cp -a "$bench/sites/$path" "$snapshot/sites/"; done
  cp -r --sparse=always "$RUNNER_TEMP/mysql" "$snapshot/data"
  start_mariadb
  wait_for_mariadb
}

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
