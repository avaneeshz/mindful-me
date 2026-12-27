#!/usr/bin/env bash
# Every scenario, side by side, each with its own user. Exits non-zero if a check fails.
cd "$(dirname "$0")"
out="$(mktemp -d)"
pids=()
start() { local user=$1; shift; (U=$user node "$@" >"$out/$user" 2>&1) & pids+=($!); }
start 1 activities.mjs
start 2 activities.mjs touch
start 3 keyboard.mjs
start 4 edit-drag.mjs
start 5 edit-drag.mjs touch
start 8 edit-menu.mjs
start g edit-menu.mjs touch
start 6 header.mjs
start 7 header.mjs touch
start 9 rules.mjs
start a subtypes.mjs
start e subtypes.mjs touch
start c subtypes-more.mjs
status=0
for pid in "${pids[@]}"; do wait "$pid" || status=1; done
cat "$out"/*
exit $status
