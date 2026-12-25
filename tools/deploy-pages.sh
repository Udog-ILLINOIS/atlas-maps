#!/bin/bash
# tools/deploy-pages.sh <static folder>: replaces the gh-pages branch with that folder (one commit, no history).
set -euo pipefail
src=$(cd "$1" && pwd); test -f "$src/index.html"; root=$(cd "$(dirname "$0")/.." && pwd)
url=$(git -C "$root" remote get-url origin); t=$(mktemp -d); cp -r "$src/." "$t"; touch "$t/.nojekyll"; cd "$t"
git init -q -b gh-pages; git add -A
git -c user.name=Claude -c user.email=noreply@anthropic.com commit -qm "Deploy Atlas Maps

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01R7Xzx57DbhrxNBHEZ4pjEr"
git push -q --force "$url" gh-pages; rm -rf "$t"; echo deployed
