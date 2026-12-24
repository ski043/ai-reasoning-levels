#!/bin/bash
# Gives a fresh container the saved sign-ins and nothing else, then runs the command.
set -e
mkdir -p ~/.claude ~/.codex ~/.grok
cp /opt/hotel/codex-config.toml ~/.codex/config.toml
[ -f /auth/codex.json ] && install -m 600 /auth/codex.json ~/.codex/auth.json
[ -f /auth/grok.json ] && install -m 600 /auth/grok.json ~/.grok/auth.json
[ -f /auth/claude-token ] && export CLAUDE_CODE_OAUTH_TOKEN="$(cat /auth/claude-token)"
exec "$@"
