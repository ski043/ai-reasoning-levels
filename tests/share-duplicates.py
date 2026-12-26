# Usage: python3 tests/share-duplicates.py [seconds]
# Saves disk space: identical package files (over 200 KB) of the saved copies in homepage/ are stored only once.
# Uses APFS clones, so every file stays where it is with the same content. Only touches node_modules inside homepage/.
import os,sys,hashlib,subprocess,time,collections
limit=float(sys.argv[1]) if len(sys.argv)>1 else 100; t0=time.time()
root=os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),'homepage')
sizes=collections.defaultdict(list)
for d,ds,fs in os.walk(root):
    ds[:]=[x for x in ds if not os.path.islink(os.path.join(d,x))]
    if '/node_modules' not in d: continue
    for f in fs:
        p=os.path.join(d,f)
        if os.path.islink(p): continue
        s=os.stat(p)
        if s.st_size>200_000 and s.st_nlink==1: sizes[s.st_size].append(p)
def h(p):
    m=hashlib.sha256()
    with open(p,'rb') as f:
        while b:=f.read(1<<22): m.update(b)
    return m.hexdigest()
saved=n=0
for size in sorted((k for k in sizes if len(sizes[k])>1),key=lambda k:-k*len(sizes[k])):
    first={}
    for p in sizes[size]:
        if time.time()-t0>limit: print('time is up, run again'); print(n,'files,',round(saved/1e9,1),'GB handled'); sys.exit()
        x=h(p)
        if x not in first: first[x]=p; continue
        tmp=p+'.clone-tmp'; st=os.stat(p)
        subprocess.run(['cp','-c',first[x],tmp],check=True)
        if h(tmp)!=x: os.remove(tmp); print('skipped',p); continue
        os.chmod(tmp,st.st_mode); os.utime(tmp,(st.st_atime,st.st_mtime)); os.replace(tmp,p); saved+=size; n+=1
print('done',n,'files,',round(saved/1e9,1),'GB handled')
