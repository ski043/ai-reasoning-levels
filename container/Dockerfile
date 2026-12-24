FROM node:26-trixie-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl git ripgrep jq procps lsof unzip less \
      build-essential python3 python3-pip python3-venv \
      blender python3-numpy xvfb xauth libgl1-mesa-dri libegl1 ffmpeg sqlite3 \
      fonts-liberation \
 && rm -rf /var/lib/apt/lists/*

ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright NODE_PATH=/usr/local/lib/node_modules
RUN npm install -g playwright@1.66.1 \
 && playwright install --with-deps chromium \
 && chmod -R a+rX /opt/playwright \
 && rm -rf /var/lib/apt/lists/*

RUN npm install -g @anthropic-ai/claude-code@2.1.357 @openai/codex@0.180.0

RUN useradd --create-home --shell /bin/bash agent \
 && mkdir /work && chown agent:agent /work
USER agent
RUN curl -fsSL https://x.ai/cli/unified/install.sh | bash -s 2.0.25
RUN names=$(find ~/.grok/runtime -name SKILL.md -printf '%h\n' | xargs -n1 basename | sort -u | sed 's/.*/"&"/' | paste -sd,) \
 && test -n "$names" \
 && printf '\n[skills]\ndisabled = [%s]\n\n[features]\nsubagent_bundle = false\n' "$names" >> ~/.grok/config.toml

ENV PATH=/home/agent/.local/bin:/home/agent/.grok/bin:$PATH \
    DISABLE_AUTOUPDATER=1 NEXT_TELEMETRY_DISABLED=1 \
    GROK_CURSOR_SKILLS_ENABLED=0 GROK_CLAUDE_SKILLS_ENABLED=0 \
    GROK_SUBAGENT_BUNDLE=0 GROK_AGENT_HOST_RUNTIME_DIR=/tmp/grok-runtime
COPY codex-config.toml start.sh login-inside.sh /opt/hotel/
WORKDIR /work
ENTRYPOINT ["/opt/hotel/start.sh"]
CMD ["bash"]
