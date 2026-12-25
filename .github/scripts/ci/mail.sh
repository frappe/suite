#!/usr/bin/env bash
# Bring up a bench with a mail server and run the mail and calendar tests that need one.
set -euo pipefail
here="$(dirname "$(readlink -f "$0")")"
source "$here/bench-lib.sh"
site=suite.localhost
MAIL=1 SITE_CONFIG='{"allow_tests":true,"developer_mode":1,"mute_emails":1,"pause_scheduler":1,"root_login":"root","root_password":"root",
  "mail":{"server_url":"http://127.0.0.1:8080","username":"admin","password":"admin","verify_ssl":0}}' bash "$here/bench-up.sh"

cd "$bench"
# These tests skip on a site without a mail server, which would pass while testing nothing.
(cd sites && ../env/bin/python - "$site" <<'PY'
import sys

import frappe

frappe.init(sys.argv[1])
frappe.connect()

from suite.mail.tests.base import _stalwart_available

if not _stalwart_available():
    sys.exit("The site has no mail server, so the live tests would skip.")
PY
)
modules="$RUNNER_TEMP/mail-modules"
(cd apps/suite && { grep -rl StalwartIntegrationTestCase --include='test_*.py' suite; echo suite/mail/tests/test_automation_sieve_compiles.py; }) \
  | sort -u | sed 's#/#.#g; s#\.py$##' > "$modules"
export TYPE=server
if [[ -n "${IMPACT_DIR:-}" ]]; then export IMPACT_UNITTEST=1; fi
run() { pilot frappe --site "$site" run-tests --app suite --module-list-path "$modules" --workers "${WORKERS:-6}" --retries 1 2>&1 | tee "$RUNNER_TEMP/mail-tests.log"; }
if ! run; then
  # A retry repeats a test but not a class whose setup failed, and setup waits on three services.
  sed 's/\x1b\[[0-9;]*m//g' "$RUNNER_TEMP/mail-tests.log" | sed -nE 's/^ *(ERROR|FAIL) +[^ ]+ \((.*)\)$/\2/p' | sed -E 's/\.[A-Z].*//' | sort -u > "$modules"
  [[ -s "$modules" ]] || exit 1
  echo "::warning::Running these again: $(paste -sd' ' "$modules")"
  run
fi
