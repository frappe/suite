#!/usr/bin/env bash
# Check out this run's commit and its parent on a runner whose image has a copy of the repository, so that only what
# changed since the image was built is downloaded. The image has this script at /opt/ci/checkout.sh.
set -euo pipefail
baked=/opt/ci/repo.git
cd "$GITHUB_WORKSPACE"
git init --quiet .
echo "$baked/objects" > .git/objects/info/alternates
cp "$baked/shallow" .git/shallow
git update-ref refs/baked "$(git -C "$baked" rev-parse refs/heads/baked)"
git remote add origin "https://github.com/$GITHUB_REPOSITORY"
git config core.sparseCheckout true
printf '%s\n' '/*' '!/wayfinder/' '!/suite/locale/main.pot' '!/suite/mail/docs/' '!/suite/public/drive/fonts/' > .git/info/sparse-checkout
git fetch --quiet --no-tags --depth 2 origin "$GITHUB_SHA"
git -c advice.detachedHead=false checkout --quiet --detach "$GITHUB_SHA"
