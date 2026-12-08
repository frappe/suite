#!/usr/bin/env bash
# Run the mail and calendar tests that need a mail server, one module at a time.
#
# Usage (from the bench directory): run-mail-live-tests.sh <site>
set -euo pipefail

site=$1

# These tests skip on a site without a mail server, which would pass while testing nothing.
(
  cd sites
  ../env/bin/python - "$site" <<'PY'
import sys

import frappe

frappe.init(sys.argv[1])
frappe.connect()

from suite.mail.tests.base import _stalwart_available

if not _stalwart_available():
    sys.exit("The site has no mail server, so the live tests would skip.")
PY
)

files="$(
  cd apps/suite
  grep -rl StalwartIntegrationTestCase --include='test_*.py' suite
  echo suite/mail/tests/test_automation_sieve_compiles.py
)"

# Mailroom takes 300 requests from a tenant in each clock minute, and a module sends about 20.
# Run unpaced, 15 modules fit in one minute and the rest of that minute is refused.
modules_per_minute=8
minute=""
started=0

status=0
for file in $(sort <<< "$files"); do
  if [[ "$(date +%H%M)" != "$minute" ]]; then
    started=0
  elif (( started >= modules_per_minute )); then
    sleep $(( 60 - 10#$(date +%S) ))
    started=0
  fi
  minute="$(date +%H%M)"
  started=$(( started + 1 ))

  module="$(sed 's#/#.#g; s#\.py$##' <<< "$file")"
  echo "::group::$module"
  pilot frappe --site "$site" run-tests --module "$module" || status=1
  echo "::endgroup::"
done
exit "$status"
