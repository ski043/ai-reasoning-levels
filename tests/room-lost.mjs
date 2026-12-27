// room-lost.mjs <seconds> <name>=<port>[=<steps json>] ... : opens each room in its own Chrome at the same time and
// prints when a page loses its 3D picture (webglcontextlost). All at once = the Mac's graphics card, only one = that room.
import {createRequire} from "module";const {chromium}=createRequire(process.cwd()+"/x.js")("playwright");
const [,,secs,...rooms]=process.argv,t=()=>new Date().toTimeString().slice(0,8);
await Promise.all(rooms.map(async r=>{const [name,port,...s]=r.split("=");const steps=JSON.parse(s.join("=")||"[]");
 const b=await chromium.launch({channel:"chrome",headless:true,args:["--use-angle=metal","--enable-gpu","--ignore-gpu-blocklist"]});
 const p=await b.newPage({viewport:{width:1920,height:1080}});let lost=0;
 p.on("console",m=>{if(/PICTURE/.test(m.text())){if(/LOST/.test(m.text()))lost++;console.log(t(),name,m.text())}});
 await p.addInitScript(()=>{for(const [e,n] of [["webglcontextlost","LOST"],["webglcontextrestored","BACK"]])addEventListener(e,()=>console.log("PICTURE "+n),true)});
 const end=Date.now()+secs*1000;await p.goto("http://localhost:"+port);await p.waitForTimeout(4000);
 for(const q of steps){await p.locator(q).first().click({timeout:8000}).catch(e=>console.log(name,"FAIL",q));await p.waitForTimeout(1500)}
 console.log(t(),name,"in place");await p.waitForTimeout(Math.max(0,end-Date.now()));console.log(name,"lost",lost,"times");await b.close()}));
