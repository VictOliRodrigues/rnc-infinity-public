#!/bin/bash
# stop-verify.sh
# Runs when Claude tries to finish a task (Stop event).
# "Employee-grade verification" — the agent cannot declare "Done!" until the
# monorepo actually type-checks and lints.
#
# NOTE: like the reference project, this hook is NOT wired in settings.json by
# default. The RNC workflow is deliberately TDD-first and the agent NEVER runs
# the test suite (the user runs `pnpm test` manually). Enable this only if you
# want a hard type/lint gate on Stop — and keep tests out of it to honor that
# philosophy.
#
# The stop_hook_active field prevents infinite loops: when Claude retries after
# fixing errors, the system sets this to true so we let it through.

INPUT=$(cat)

STOP_ACTIVE=$(echo "$INPUT" | python -c "import json,sys; d=json.load(sys.stdin); print(str(d.get('stop_hook_active', False)).lower())" 2>/dev/null || echo "false")
if [ "$STOP_ACTIVE" = "true" ]; then
  exit 0
fi

ERRORS=""
CHECKS_RUN=0

run_tsc() {
  local dir="$1"
  if [ -f "$dir/tsconfig.json" ]; then
    CHECKS_RUN=$((CHECKS_RUN + 1))
    TSC_OUTPUT=$(cd "$dir" && npx tsc --noEmit 2>&1)
    if [ $? -ne 0 ]; then
      ERRORS="${ERRORS}TYPE CHECK FAILED ($dir):\n$(echo "$TSC_OUTPUT" | head -30)\n\n"
    fi
  fi
}

run_eslint() {
  local dir="$1"
  if [ -f "$dir/.eslintrc" ] || [ -f "$dir/.eslintrc.js" ] || [ -f "$dir/.eslintrc.json" ] || \
     [ -f "$dir/.eslintrc.yml" ] || [ -f "$dir/eslint.config.js" ] || \
     [ -f "$dir/eslint.config.mjs" ] || [ -f "$dir/eslint.config.ts" ]; then
    CHECKS_RUN=$((CHECKS_RUN + 1))
    ESLINT_OUTPUT=$(cd "$dir" && npx eslint . --quiet 2>&1)
    if [ $? -ne 0 ]; then
      ERRORS="${ERRORS}LINT FAILED ($dir):\n$(echo "$ESLINT_OUTPUT" | head -30)\n\n"
    fi
  fi
}

# --- Root-level checks ---
run_tsc "."
run_eslint "."

# --- Monorepo packages (RNC layout) ---
for SUBDIR in apps/web packages/core packages/db; do
  if [ -d "$SUBDIR" ]; then
    run_tsc "$SUBDIR"
    run_eslint "$SUBDIR"
  fi
done

# --- Report ---
if [ -n "$ERRORS" ]; then
  SUMMARY="Verification failed ($CHECKS_RUN checks ran). Fix these errors before completing:\n\n${ERRORS}"
  printf '{"decision":"block","reason":"%s"}' "$(echo "$SUMMARY" | python -c "import json,sys; print(json.dumps(sys.stdin.read())[1:-1])")"
  exit 2
fi

exit 0
