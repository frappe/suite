# Shared bench helpers; source this file.
export PATH="$HOME/pilot/bin:$HOME/.local/bin:$PATH"
export MYSQL_PWD=root
bench="$HOME/pilot/benches/frappe-bench"
db=(mariadb --host=127.0.0.1 --port=3306 --user=root)

start_mariadb() {
  docker run --detach --name mariadb --network host --tmpfs /var/lib/mysql:rw,size=2g \
    --env MARIADB_ROOT_PASSWORD=root --env MARIADB_ROOT_HOST=% "${1:-mariadb:10.6}" \
    --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci \
    --innodb-flush-log-at-trx-commit=0 --sync-binlog=0 --skip-log-bin \
    --innodb-buffer-pool-size=512M --table-open-cache=4000 > /dev/null
}

wait_for_mariadb() {
  # The image runs a first server without networking while it initialises, so only TCP counts.
  printf '[client]\nskip-ssl\n' > "$HOME/.my.cnf"
  timeout 60 bash -c 'until mariadb --host=127.0.0.1 --port=3306 --user=root -e "SELECT 1" > /dev/null 2>&1; do sleep 0.2; done'
}
