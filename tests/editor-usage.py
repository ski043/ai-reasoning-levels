# Usage: python3 usage.py 03 04 ...  Prints tools, tokens, and possible rule breaks for each room.
import re,json,glob,os,sys,collections
for r in sys.argv[1:]:
    c=collections.Counter(); u=collections.Counter(); bad=[]; seen={}; cost=None
    files=glob.glob(os.path.expanduser(f'~/.claude/projects/-Users-janmarshal-programmieren-ai-video-editors-editor-{r}/**/*.jsonl'),recursive=True)
    for f in files:
        for l in open(f):
            d=json.loads(l)
            if d.get('type')=='cost-state': cost=d['totalCostUSD']
            m=d.get('message') or {}
            if d.get('type')!='assistant': continue
            seen[m['id']]=m.get('usage',{})
            for b in m['content']:
                if b.get('type')=='tool_use':
                    c[b['name']]+=1; s=json.dumps(b['input'])
                    others=[x for x in re.findall(r'room-(\d\d)',s) if x!=r]
                    if b['name']=='Skill' or (b['name'].startswith('mcp__') and not b['name'].startswith('mcp__t3-code__')) or '/skills/' in s or 'model-testing' in s or others: bad.append((b['name'],s[:200]))
    for x in seen.values():
        for k in('input_tokens','output_tokens','cache_read_input_tokens','cache_creation_input_tokens'): u[k]+=x.get(k,0) or 0
    print(r,'files',len(files),dict(c),dict(u),'cost USD',cost,'possible rule breaks:',len(bad),bad[:8])
