#!/bin/sh
set -e
if command -v gitleaks >/dev/null 2>&1; then
  gitleaks git --staged --no-banner --redact
else
  echo "pre-commit: gitleaks not installed (brew install gitleaks); secret scan skipped, CI still runs it" >&2
fi
npm run check
