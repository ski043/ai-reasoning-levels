# sound-position.py <editor url> <folder with moon.mp4, music.mp3>  Where does the sound of trimmed, moved, and split clips land in the export?
import json,subprocess,sys,time,urllib.request,array
U,fx=sys.argv[1],sys.argv[2]
def J(m,p,b=None,raw=None):
    r=urllib.request.Request(U+p,method=m,data=raw if raw is not None else (json.dumps(b).encode() if b is not None else None),headers={} if raw is not None else {"content-type":"application/json"})
    return json.load(urllib.request.urlopen(r))
v=J("POST","/api/media?name=moon.mp4",raw=open(fx+"/moon.mp4","rb").read())["id"]
a=J("POST","/api/media?name=music.mp3",raw=open(fx+"/music.mp3","rb").read())["id"]
c=lambda m,s,i,o,vol=1:dict(id=f"c{s}{i}{m[-4:]}",mediaId=m,start=s,**{"in":i},out=o,volume=vol,fadeIn=0,fadeOut=0)
for name,clips,aud in [("one clip, not split (0-6)",[c(v,0,0,6)],[]),("same clip after a gap, start trimmed: must play 3-5 s",[c(v,3,2,4)],[]),("untrimmed at 3-5 s",[c(v,3,0,2)],[]),("split at 2, second half moved to 4-6 s",[c(v,0,0,2),c(v,4,2,4)],[])
]:
    p=J("POST","/api/projects",dict(name="t",width=640,height=360,fps=30,clips=clips,audio=aud,titles=[]))
    e=J("POST",f"/api/projects/{p['id']}/exports")
    for _ in range(150):
        s=J("GET","/api/exports/"+e["id"])
        if s["status"] in("done","failed"):break
        time.sleep(.2)
    pcm=subprocess.run(["ffmpeg","-v","error","-i",f"{U}/api/exports/{e['id']}/file","-ac","1","-ar","8000","-f","s16le","-"],capture_output=True).stdout
    x=array.array("h",pcm);w=1600
    print(name,s["status"],"loudness every 0.2 s:",[round((sum(q*q for q in x[i:i+w])/w)**.5/100) for i in range(0,len(x)-w+1,w)])
