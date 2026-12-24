#!/bin/bash
# Asks each model, on low and in its own fresh container, to answer and list its skills.
cd "$(dirname "$0")"
Q='Do not use any tools. Reply with exactly two lines. Line 1: READY and the result of 17*23. Line 2: the names of all skills available to you, or NONE.'
run() {
  local name=$1; shift
  local out; out=$(docker run --rm --init -e Q="$Q" -v ai-hotel-auth:/auth:ro ai-hotel-agent bash -c "$*" 2>&1)
  printf '=== %s\n%s\n' "$name" "$out"
}
for m in opus sonnet; do
  run "claude-$m-5-6" "claude -p \"\$Q\" --model claude-$m-5-6 --effort low --disable-slash-commands --dangerously-skip-permissions --output-format stream-json --verbose | jq -c 'if .type==\"system\" and .subtype==\"init\" then {model,skills,mcp_servers} elif .type==\"result\" then {result,is_error,models:(.modelUsage//{}|keys)} else empty end'" &
done
run "gpt-6.3-astra" "codex exec --skip-git-repo-check -m gpt-6.3-astra --effort low \"\$Q\" </dev/null; codex mcp list" &
run "gemini-4-neon" "grok models | grep -i neon; grok --no-auto-update -p \"\$Q\" -m gemini-4-neon --effort low --output-format json; grok inspect --json | jq -c '{skills,mcpServers}'" &
wait
