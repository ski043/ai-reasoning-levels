# loudness.py <editor url>: per-channel peak of a mono tone (peak 0.25) and a stereo tone (0.25) at volume 1, in the export
import sys,json,subprocess,time,urllib.request,array,tempfile,os
U=sys.argv[1];D=tempfile.mkdtemp()
def J(m,p,b=None,raw=None):
    r=urllib.request.Request(U+p,method=m,data=raw if raw is not None else (json.dumps(b).encode() if b is not None else None),headers={} if raw is not None else {"content-type":"application/json"})
    return json.load(urllib.request.urlopen(r))
for name,ac,ext in(("mono","1","wav"),("stereo","2","wav"),("mono","1","mp3")):
    f=f"{D}/{name}.{ext}";subprocess.run(["ffmpeg","-v","error","-f","lavfi","-i","aevalsrc="+"|".join(["0.25*sin(2*PI*440*t)"]*int(ac))+":s=48000:d=3",f],check=True)
    m=J("POST",f"/api/media?name={name}.{ext}",raw=open(f,"rb").read())["id"]
    p=J("POST","/api/projects",dict(name="t",width=640,height=360,fps=30,clips=[],audio=[dict(id="a",mediaId=m,start=0,**{"in":0},out=3,volume=1,fadeIn=0,fadeOut=0)],titles=[]))
    e=J("POST",f"/api/projects/{p['id']}/exports")
    for _ in range(100):
        s=J("GET","/api/exports/"+e["id"])
        if s["status"] in("done","failed"):break
        time.sleep(.2)
    x=array.array("f",subprocess.run(["ffmpeg","-v","error","-ss","1","-t","1","-i",f"{U}/api/exports/{e['id']}/file","-f","f32le","-"],capture_output=True).stdout)
    print(name,ext,s["status"],"in 0.25 -> left %.3f right %.3f"%(max(x[::2]),max(x[1::2])))
