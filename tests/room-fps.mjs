// room-fps.mjs <port> [button to click first]: frames per second over 5 seconds, nothing else running in the browser. Run where playwright is installed.
import {createRequire} from "module";const {chromium}=createRequire(process.cwd()+"/x.js")("playwright");
const b=await chromium.launch({channel:"chrome",headless:true,args:["--use-angle=metal","--enable-gpu","--ignore-gpu-blocklist"]});
const p=await b.newPage({viewport:{width:1920,height:1080}});await p.goto("http://localhost:"+process.argv[2]);await p.waitForTimeout(5000);
if(process.argv[3]){await p.locator(process.argv[3]).first().click();await p.waitForTimeout(5000)}
console.log("fps",await p.evaluate(()=>new Promise(r=>{let n=0,s=performance.now();const f=()=>{n++;performance.now()-s<5000?requestAnimationFrame(f):r(Math.round(n/5))};requestAnimationFrame(f)})));await b.close();
