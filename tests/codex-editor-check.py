"""Isolation check for a Codex room: python3 codex-check.py <NN>. Prints what instructions it was given."""
import json,sys,glob,os
nn=sys.argv[1]
for f in sorted(glob.glob(os.path.expanduser('~/.codex/sessions/2026/12/2*/*.jsonl'))):
    with open(f) as h: first=h.readline()
    m=json.loads(first)['payload']
    if not str(m.get('cwd','')).endswith('editor-'+nn): continue
    raw=first+open(f).read()
    print('==',os.path.basename(f),m.get('source'),m.get('originator'),len(raw))
    tools={}; ctx=set()
    for l in raw.splitlines()[1:]:
        try: d=json.loads(l)
        except ValueError: continue
        p=d.get('payload') or {}
        if d['type']=='turn_context': ctx.add((p.get('model'),p.get('effort')))
        if p.get('type')=='message' and p.get('role') in('developer','user'):
            t=' '.join(c.get('text','') for c in p['content']); print(' ',p['role'],len(t),repr(t[:140]))
        if p.get('type') in('function_call','custom_tool_call'): tools[p['name']]=tools.get(p['name'],0)+1
    print('  model',ctx,'tools',tools)
    print('  ',{k:raw.count(k) for k in['SKILL.md','/skills/','memory_summary','MEMORY.md','AGENTS.md','pstack','insforge','node_repl','cargomarshal','supabase','mcp__']})
