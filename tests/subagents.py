"""python3 tests/subagents.py : sub-agents per run, from the original logs, plus time, cost, tests, tokens out and lines of code. Writes results/final/chart-data.csv"""
import collections, csv, glob, json, os, re
from concurrent.futures import ProcessPoolExecutor
h, P = os.path.expanduser("~"), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENV = "programmieren-ai-hotel-rooms-room-", "programmieren-ai-video-editors-editor-"

def claude(run):
    kind, nr = run
    base = f"{h}/.claude/projects/-Users-janmarshal-{ENV[kind == 'editor']}{nr}"
    files = glob.glob(base + "/**/*.jsonl", recursive=True)
    subs = {f for f in files if "/subagents/" in f and "journal" not in os.path.basename(f)}
    calls, out = collections.Counter(), {}
    for f in files:
        for l in open(f):
            try: d = json.loads(l)
            except ValueError: continue
            if d.get("type") != "assistant": continue
            m = d["message"]; out[m["id"]] = m.get("usage", {}).get("output_tokens", 0) or 0
            for b in m["content"]:
                if b.get("type") == "tool_use" and b["name"] in ("Agent", "Task", "Workflow"): calls[b["name"]] += 1
    return run, len(subs), sum(out.values()), dict(calls), len(files)

def codex_all():
    r = collections.defaultdict(lambda: [0, 0, 0])
    for f in glob.glob(f"{h}/.codex/sessions/2026/12/*/*.jsonl"):
        with open(f) as o:
            m = json.loads(o.readline())["payload"]
            k = re.search(r"/(room|editor)-(\d\d)$", str(m.get("cwd", "")))
            if not k or m.get("source") == "exec": continue
            child = isinstance(m.get("source"), dict) and "subagent" in json.dumps(m["source"]).lower()
            last = 0
            for l in o:
                if '"token_count"' in l:
                    i = json.loads(l)["payload"].get("info")
                    if i: last = i["total_token_usage"]["output_tokens"]
            e = r[k.groups()]; e[0] += 1; e[1] += child; e[2] += last
    return dict(r)

def gemini(run):
    kind, nr = run
    fs = glob.glob(f"{h}/.cursor/projects/*-{kind}-{nr}/agent-transcripts/**/*.jsonl", recursive=True)
    calls = collections.Counter(x["name"] for f in fs for l in open(f) for c in [json.loads(l).get("message", {}).get("content", [])] if isinstance(c, list) for x in c if x.get("type") == "tool_use")
    return run, sum("subagent" in f for f in fs), {k: v for k, v in calls.items() if re.search("task|agent", k, re.I)}, len(fs)

if __name__ == "__main__":
    src = open(f"{P}/homepage/server.mjs").read().split("const ROOMS = [")[1].split("].map(")[0]
    rows, kind = [], "room"
    for l in src.splitlines():
        if "Video editors" in l: kind = "editor"
        for a in re.findall(r'\["(\d\d)", "(\w+)", "(\w+)", "([^"]*)", ([\d.]+), ([\d.]+)', l): rows.append((kind, *a))
    code = {}
    for l in open(f"{P}/results/final/code-stats.txt"):
        k = l.split()
        if l.startswith("## "): sec = l[3:].strip().rstrip("s")
        elif k and k[0].isdigit(): code[sec, k[0]] = k[2]
    cx = codex_all()
    with ProcessPoolExecutor(6) as ex:
        cl = {x[0]: x for x in ex.map(claude, [r[:2] for r in rows if r[2] in ("opus", "sonnet")])}
        ge = {x[0]: x for x in ex.map(gemini, [r[:2] for r in rows if r[2] == "gemini"])}
    out = csv.writer(open(f"{P}/results/final/chart-data.csv", "w"))
    out.writerow("kind nr model level name minutes usd passed total subagents output_tokens lines".split())
    total = 0
    for k, nr, model, level, name, mins, usd in rows:
        run = k, nr; t = json.load(open(f"{P}/results/{k}-{nr}.json")); total += float(mins)
        if model in ("opus", "sonnet"): s, tok, info = cl[run][1], cl[run][2], cl[run][3:]
        elif model == "astra": e = cx.get(run, [0, 0, 0]); s, tok, info = e[1], e[2], e[0]
        else: s, tok, info = ge[run][1], "", ge[run][2:]
        out.writerow([k, nr, model, level, name, mins, usd, t["passed"], t["total"], s, tok, code.get(run, "")])
        print(k, nr, model, level, "subagents", s, "| out", tok, "| lines", code.get(run), "|", f"{t['passed']}/{t['total']}", "|", info)
    print("total hours", round(total / 60, 1))
