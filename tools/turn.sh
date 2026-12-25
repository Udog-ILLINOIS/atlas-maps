#!/bin/sh
# One browser or heavy run at a time on this shared machine: sh tools/turn.sh <command...>
exec flock -w 900 /tmp/atlas-heavy.lock "$@"
