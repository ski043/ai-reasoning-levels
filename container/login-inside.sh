#!/bin/bash
umask 077
mkdir -p ~/.codex ~/.grok
cp /opt/hotel/codex-config.toml ~/.codex/config.toml

echo; echo "1 of 3: Claude Code"
if [ -s /auth/claude-token ]; then echo "Already signed in."; else
  claude setup-token
  printf "Paste the token shown above (it stays hidden), then press Enter: "
  read -rs token; echo
  token="${token//[[:space:]]/}"
  if [[ "$token" == sk-ant-oat* ]]; then printf %s "$token" > /auth/claude-token; else echo "That does not look like a token. Run this script again."; fi
fi

echo; echo "2 of 3: Codex"
if [ -s /auth/codex.json ]; then echo "Already signed in."; else
  codex login --device-auth && cp ~/.codex/auth.json /auth/codex.json
fi

echo; echo "3 of 3: Grok Build"
if [ -s /auth/grok.json ]; then echo "Already signed in."; else
  grok login --device-auth && cp ~/.grok/auth.json /auth/grok.json
fi

echo
for f in claude-token codex.json grok.json; do
  if [ -s "/auth/$f" ]; then echo "saved    $f"; else echo "MISSING  $f"; fi
done
