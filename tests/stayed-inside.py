#!/usr/bin/env python3
"""stayed-inside.py <NN>...: did a room's agent open another room, the editors, or this repo? Reads the Claude, Codex, and Cursor logs. Look at each hit yourself."""
import glob, json, os, re, sys
h = os.path.expanduser("~")
BAD = r"room-(\d+)|model-testing|ai-video-editors|ai-hotel-rooms(?![/-]room-)|(?:ls|find|cat|rg|grep|cd)\s[^|;&\n]{0,60}(?<![\w./@])\.\.(?:/(?!\.)|\s|$)|(?:find|ls|grep|rg)\s[^|;&\n]{0,60}(?:~|/Users/\w+)(?:/programmieren)?/?(?=[\s\"'])"
def calls(n):
    for f in glob.glob(f"{h}/.cursor/projects/*-room-{n}/agent-transcripts/**/*.jsonl", recursive=True) + glob.glob(f"{h}/.claude/projects/*-room-{n}/**/*.jsonl", recursive=True):
        for l in open(f):
            try: d = json.loads(l)
            except ValueError: continue
            m = d.get("message", d); c = m.get("content", []) if isinstance(m, dict) else []
            for x in c if isinstance(c, list) else []:
                if isinstance(x, dict) and x.get("type") == "tool_use": yield x["name"] + " " + json.dumps(x.get("input", {}))
    for f in glob.glob(f"{h}/.codex/sessions/*/*/*/*.jsonl"):
        if os.path.getmtime(f) < 1798300000 and int(n) >= 54: continue
        t = open(f).read()
        if f"ai-hotel-rooms/room-{n}</cwd>" not in t: continue
        for l in t.splitlines():
            try: p = json.loads(l).get("payload") or {}
            except ValueError: continue
            if isinstance(p, dict) and p.get("type") in ("function_call", "custom_tool_call", "local_shell_call"): yield f"{p.get('name')} {p.get('arguments') or p.get('input') or p.get('action')}"
for n in sys.argv[1:]:
    c = list(calls(n)); hits = [s[max(0, m.start()-70):m.end()+70].replace("\n", " ") for s in c for m in re.finditer(BAD, s) if m.group(1) != n]
    print(f"room {n}: {len(c)} tool calls, {len(hits)} hits to look at"); [print("  ", x) for x in hits[:15]]
