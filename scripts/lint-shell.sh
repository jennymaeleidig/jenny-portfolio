#!/usr/bin/env bash
# Lint repository shell scripts with ShellCheck.
set -euo pipefail

if ! command -v shellcheck >/dev/null 2>&1; then
  echo "error: shellcheck is required, install it with 'brew install shellcheck' or 'apt install shellcheck'" >&2
  exit 1
fi

if (($# > 0)); then
  exec shellcheck -S style "$@"
fi

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)

exec shellcheck -S style \
  "$root"/scripts/*.sh \
  "$root"/layouts/*.sh \
  "$root/content/identity.sh" \
  "$root/tests/fixtures/site/identity.sh"
