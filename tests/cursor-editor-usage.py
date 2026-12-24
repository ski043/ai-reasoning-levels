#!/usr/bin/env python3
"""cursor-editor-usage.py <NN or room-NN> <start of thread id>: cost of a Gemini run (T3 provider log) and opened skills / MCP tools (Cursor transcript)."""
import collections, glob, json, os, re, sys
h = os.path.expanduser("~")
name = sys.argv[1] if "room" in sys.argv[1] else "editor-" + sys.argv[1]
log = open(glob.glob(f"{h}/.t3/userdata/logs/provider/events.mcp-launch-{sys.argv[2]}*.log")[0]).read()
u = json.loads(re.findall(r'"usage":(\{[^}]*"totalTokens"[^}]*\})', log)[-1])
new, cached, out = u["inputTokens"] - u["cacheReadTokens"], u["cacheReadTokens"], u["outputTokens"]
# Gemini 4 Neon: $3 new, $0.15 cached, $15 output per million (output includes thinking).
print(f"{name}: new {new}, cached {cached}, out {out}, cost USD {(new*3 + cached*.15 + out*15)/1e6:.2f}")
c = collections.Counter()
for f in glob.glob(f"{h}/.cursor/projects/*-{name}/agent-transcripts/**/*.jsonl", recursive=True):
    for l in open(f):
        d = json.loads(l); ct = d.get("message", d).get("content", [])
        for x in ct if isinstance(ct, list) else []:
            if x.get("type") == "tool_use":
                c[x["name"]] += 1; s = json.dumps(x.get("input", {}))
                if re.search(r"skill|\.cursor/|\.claude|\.agents/|\.codex|ai-video-editors|model-testing", s, re.I): print("  CHECK:", x["name"], s[:250])
print("  tools:", dict(c))
