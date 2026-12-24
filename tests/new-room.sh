#!/bin/bash
# Usage: new-room.sh [--codex] <number>...  Makes clean room folders from the starter. Never touches an existing one.
# --codex adds the clean Codex setup and marks the folder as trusted, because Codex ignores the setup otherwise.
[ "$1" = --codex ] && { codex=1; shift; }
here=$(cd "$(dirname "$0")/.." && pwd); rooms=$here/../ai-hotel-rooms
for n in "$@"; do d=$rooms/room-$n
  [ -e "$d" ] && { echo "room-$n already exists"; continue; }
  rsync -a --exclude node_modules --exclude .next "$here/starter/" "$d/"; mkdir -p "$d/.claude"
  cp "$here/tests/room-settings.json" "$d/.claude/settings.local.json"
  if [ -n "$codex" ]; then cp -R "$here/tests/room-codex" "$d/.codex"
    (cd "$d" && codex exec --trust --skip-git-repo-check -m gpt-6.3-astra --effort low -s read-only "Do not run anything. In one line each: how many skills are listed in your instructions, which MCP servers, and are there any memories about the user?" </dev/null 2>/dev/null | tail -4)
  fi; echo "room-$n ready"
done
