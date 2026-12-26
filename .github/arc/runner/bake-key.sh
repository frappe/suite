#!/usr/bin/env bash
# Print what decides the baked runner image: the packages, what the installed sites are made of, and the way it is built.
# Two commits with the same key would bake the same image. Needs the base image's digest, as BASE_DIGEST.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
{
  echo "$BASE_DIGEST"
  bash .github/scripts/ci/install-node-modules.sh lock
  # Without a bench here, these leave out the framework's commit, which the base image's digest stands for.
  # The bundles change with most merges, and a job without them takes those of its own run.
  HOME=/nonexistent bash .github/scripts/ci/site-keys.sh | grep -v bundles=
  git ls-files -s -- e2e/package.json e2e/yarn.lock .github/arc/runner/Dockerfile.bench .github/arc/runner/bake.sh \
    ':(glob).github/scripts/ci/*.sh'
} | sha256sum | cut -c1-20
