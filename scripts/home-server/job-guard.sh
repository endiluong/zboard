#!/usr/bin/env bash
# Runs before every job this runner picks up (ACTIONS_RUNNER_HOOK_JOB_STARTED). A copy lives in
# ~/actions-runner, so a branch can't change it. Anything other than the deploy workflow on main of
# endiluong/zboard, started by a push or by hand, fails here before any of its steps run.
set -u
want_repo=endiluong/zboard
want_wf="$want_repo/.github/workflows/deploy-home.yml@refs/heads/main"
why=
[ "${GITHUB_REPOSITORY:-}" = "$want_repo" ] || why="repository ${GITHUB_REPOSITORY:-?}"
[ -n "$why" ] || [ "${GITHUB_REF:-}" = refs/heads/main ] || why="ref ${GITHUB_REF:-?}"
[ -n "$why" ] || [ "${GITHUB_WORKFLOW_REF:-}" = "$want_wf" ] || why="workflow ${GITHUB_WORKFLOW_REF:-?}"
if [ -z "$why" ]; then
  case "${GITHUB_EVENT_NAME:-}" in push|workflow_dispatch) ;; *) why="event ${GITHUB_EVENT_NAME:-?}" ;; esac
fi
if [ -n "$why" ]; then
  echo "::error::This runner only runs ZBoard's deploy on main. Refused: $why"
  env | grep -E '^GITHUB_(REPOSITORY|REF|EVENT_NAME|WORKFLOW_REF)=' || echo "(no GITHUB_* variables in the hook)"
  exit 1
fi
echo "Job guard: deploy-home.yml on main ($GITHUB_EVENT_NAME), allowed."
