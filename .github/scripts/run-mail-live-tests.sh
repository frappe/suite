#!/usr/bin/env bash
# Run the mail and calendar tests that need a mail server.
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

modules="$RUNNER_TEMP/mail-live-modules"
(
  cd apps/suite
  {
    grep -rl StalwartIntegrationTestCase --include='test_*.py' suite
    echo suite/mail/tests/test_automation_sieve_compiles.py
  } | sort -u | sed 's#/#.#g; s#\.py$##'
) > "$modules"

log="$RUNNER_TEMP/mail-live-tests.log"
status=0
# A failed run leaves a process behind that would hold a pipe open for minutes, so the output goes to a file.
pilot frappe --site "$site" run-tests --app suite --module-list-path "$modules" --workers 5 --retries 1 > "$log" 2>&1 || status=$?
cat "$log"
[[ "$status" -ne 0 ]] || exit 0

# --retries repeats a test, but not a class whose setup failed because the mail server was busy.
failed="$(sed 's/\x1b\[[0-9;]*m//g' "$log" | sed -nE 's/^ *(ERROR|FAIL) +[^ ]+ \((.*)\)$/\2/p' | sed -E 's/\.[A-Z].*//' | sort -u)"
[[ -n "$failed" ]] || exit 1
for module in $failed; do
  echo "::warning::Running $module again on its own"
  pilot frappe --site "$site" run-tests --module "$module"
done
