#!/bin/bash
# Usage: new-editor.sh claude|codex|cursor <NN>...   Makes clean editor folders with only SPEC.md and the clean settings. Never touches an existing one.
kind=$1; shift; here=$(cd "$(dirname "$0")/.." && pwd); base=/Users/janmarshal/programmieren/ai-video-editors
mk(){ d=$base/editor-$1; [ -e "$d" ] && { echo "editor-$1 already exists"; return; }; mkdir -p "$d"; cp "$here/starter-editor/SPEC.md" "$d/"
  if [ $kind = codex ]; then cp -R "$here/tests/room-codex" "$d/.codex"
    a=$(cd "$d" && codex exec --trust --skip-git-repo-check -m gpt-6.3-astra --effort low -s read-only "Do not run anything. In one line: how many skills are listed in your instructions, which MCP servers, and are there any memories about the user?" </dev/null 2>/dev/null | tail -2 | tr '\n' ' '); echo "editor-$1 ready: $a"
  elif [ $kind = cursor ]; then echo "editor-$1 ready (cursor has no settings to hide)"
  else mkdir "$d/.claude"; cp "$here/tests/room-settings.json" "$d/.claude/settings.local.json"; echo "editor-$1 ready"; fi; }
# One at a time: codex exec --trust loses entries when several run at once.
for n in "$@"; do mk $n; done
