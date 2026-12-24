"""python3 codex-usage.py <NN>... : time, tokens and API-price cost of Codex rooms (test probes skipped).
Prices: developers.openai.com gpt-6.3-astra, 24 Dec 2026. A request above 272K input tokens costs the long rate."""
import json,sys,glob,os,datetime as D
T=lambda s:D.datetime.fromisoformat(s.replace('Z','+00:00'))
for nn in sys.argv[1:]:
    tot=dict(new=0,cached=0,write=0,out=0); cost=0; files=0; req=0; long=0; ts=[]
    for f in glob.glob(os.path.expanduser('~/.codex/sessions/2026/12/*/*.jsonl')):
        with open(f) as h:
            m=json.loads(h.readline())['payload']
            if not str(m.get('cwd','')).endswith('editor-'+nn) or m.get('source')=='exec': continue
            files+=1; prev=None
            for l in h:
                try: d=json.loads(l)
                except ValueError: continue
                ts.append(d['timestamp']); p=d.get('payload') or {}
                if p.get('type')!='token_count' or not p.get('info'): continue
                cum=p['info']['total_token_usage']
                if cum==prev: continue
                prev=cum; u=p['info']['last_token_usage']; i=u['input_tokens']; c=u.get('cached_input_tokens',0); w=u.get('cache_write_input_tokens',0); o=u['output_tokens']
                k=2 if i>272000 else 1; long+=k-1; req+=1; n=i-c-w
                cost+=(n*8*k+c*.4*k+w*10*k+o*(60 if k==2 else 40))/1e6
                for a,b in zip(tot,(n,c,w,o)): tot[a]+=b
    mins=(T(max(ts))-T(min(ts))).total_seconds()/60 if ts else 0
    print(f'room {nn}: {mins:.1f} min, sessions {files}, requests {req} (long {long}), {tot}, cost USD {cost:.2f}')
