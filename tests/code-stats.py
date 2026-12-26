# code-stats.py editors|rooms  Size and simple quality signals per run: own source only, no installs, builds, models, or media
import os,re,sys
kind=sys.argv[1]; root=sys.argv[2] if len(sys.argv)>2 else os.path.join(os.path.dirname(__file__),"..",kind); ext=(".ts",".tsx",".js",".jsx",".mjs",".mts",".css")
print("nr files lines css longest_file(lines) >600 testfiles testlines any ts-ignore emptycatch longlines>160 comments% deps strict")
for d in sorted(os.listdir(root)):
    n=l=css=big=tf=tl=an=ig=ec=lg=cm=0;mx=(0,"")
    for b,ds,fs in os.walk(os.path.join(root,d)):
        ds[:]=[x for x in ds if x not in("node_modules",".next",".tmp","dist","build","models","vendor","public",".git","assets")]
        for f in fs:
            if not f.endswith(ext) or f.endswith((".min.js",".d.ts")):continue
            p=os.path.join(b,f);t=open(p,errors="ignore").read();k=t.count("\n")+1;r=os.path.relpath(p,os.path.join(root,d))
            if re.search(r"(^|/)(tests?|e2e|__tests__)/|\.(test|spec)\.",r):tf+=1;tl+=k;continue
            if f.endswith(".css"):css+=k;continue
            n+=1;l+=k;big+=k>600;mx=max(mx,(k,r));an+=len(re.findall(r"(:\s*any\b|as any\b|<any>)",t));ig+=len(re.findall(r"@ts-(ignore|nocheck|expect-error)",t));ec+=len(re.findall(r"catch\s*(\([^)]*\))?\s*\{\s*\}",t))
            L=t.split("\n");lg+=sum(len(x)>160 for x in L);cm+=sum(x.strip().startswith(("//","/*","*")) for x in L)
    pk=open(os.path.join(root,d,"package.json")).read();dep=len(re.findall(r'"[^"]+":\s*"[\^~]?\d',pk));
    ts=os.path.join(root,d,"tsconfig.json");st="strict" if os.path.exists(ts) and re.search(r'"strict":\s*true',open(ts).read()) else "-"
    print(d[-2:],n,l,css,f"{mx[1]}({mx[0]})",big,tf,tl,an,ig,ec,lg,f"{100*cm//max(l,1)}%",dep,st)
