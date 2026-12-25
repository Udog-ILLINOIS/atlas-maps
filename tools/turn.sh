#!/bin/sh
# Shared machine. Two browser runs at a time: sh tools/turn.sh <command>
# Beside them one browser-free simulation run: sh tools/turn.sh --sim <command>
if [ "$1" = "--sim" ]; then shift; exec flock -w 1800 /tmp/atlas-sim.lock "$@"; fi
if flock -n /tmp/atlas-heavy.lock true; then exec flock -w 1800 /tmp/atlas-heavy.lock "$@"; fi
if flock -n /tmp/atlas-heavy2.lock true; then exec flock -w 1800 /tmp/atlas-heavy2.lock "$@"; fi
if [ $(($$ % 4)) -eq 0 ]; then exec flock -w 1800 /tmp/atlas-heavy.lock "$@"; fi
exec flock -w 1800 /tmp/atlas-heavy2.lock "$@"
