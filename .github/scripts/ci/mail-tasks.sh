# A mail server and the two apps between it and Suite, as extra tasks for bench-up.sh.
mail_sites=(mailroom.localhost suite-cloud.localhost)
echo "127.0.0.1 mail.example.test ${mail_sites[*]}" | sudo tee -a /etc/hosts > /dev/null

mail_apps() {
  cd "$bench"
  local app
  for app in mailroom suite_cloud; do
    git clone --quiet --depth 1 "https://github.com/frappe/$app" "apps/$app" &
  done
  wait
  # The tests of one run send more than Mailroom lets one tenant send in a minute.
  sed -i -E 's/^RATE_LIMIT = [0-9]+/RATE_LIMIT = 100000/' apps/mailroom/mailroom/api/tenant/__init__.py
  # The test domains are not in public DNS. Asking for them outlasts Suite's timeout when the box cannot reach the resolvers.
  sed -i -E 's/^NAMESERVERS = .*/NAMESERVERS = []/' apps/mailroom/mailroom/dns/resolver.py
  grep -q '^NAMESERVERS = \[\]$' apps/mailroom/mailroom/dns/resolver.py
  uv pip install --quiet --python env/bin/python -e apps/mailroom -e apps/suite_cloud
}
mail_app_list() { printf 'frappe\nsuite\nmailroom\nsuite_cloud\n' > "$bench/sites/apps.txt"; }

mail_site() {
  cd "$bench"
  frappe_site "$1"
  pilot frappe --site "$1" install-app "$2"
  merge_site_config "$1" '{"allow_tests": true, "developer_mode": 1, "mute_emails": 1}'
}
mailroom_site() { mail_site mailroom.localhost mailroom; }
suite_cloud_site() { mail_site suite-cloud.localhost suite_cloud; }

stalwart() {
  if ! docker compose version > /dev/null 2>&1; then
    sudo apt-get update -qq
    sudo apt-get install -y -qq --no-install-recommends docker-compose-v2
  fi
  # Our runner image has the server and its command.
  if [[ -f /opt/ci/stalwart.tar ]]; then
    docker load --quiet --input /opt/ci/stalwart.tar
    export STALWART_CLI=/opt/ci/bin/stalwart-cli
  fi
  # Some of GitHub's machines have a service of their own on port 443 of another loopback address.
  STALWART_HTTPS_PORT=127.0.0.1:443 bash "$GITHUB_WORKSPACE/suite/mail/tests/docker/start-stalwart.sh"
}

mail_connection() {
  cd "$bench/sites"
  ../env/bin/python "$GITHUB_WORKSPACE/.github/scripts/connect_mail_live_sites.py" --suite-site "$site" \
    --suite-cloud-url http://suite-cloud.localhost:8000 --mailroom-url http://mailroom.localhost:8000 \
    --stalwart-url http://mail.example.test:8080 --stalwart-version "${STALWART_VERSION:-v0.16.27}" \
    --stalwart-user admin --stalwart-password admin --relay-port 5870
}

task mail_apps suite
process_needs+=(mail_apps)
task mail_app_list mail_apps sites
task mailroom_site mail_app_list
task suite_cloud_site mail_app_list
task stalwart
task mail_connection web mailroom_site suite_cloud_site stalwart
