// inroom.mjs <port> '[[x,y,"name"],...]' <outprefix>: clicks things inside the 3D room and saves a picture after each
import {chromium} from "playwright";
const [,,port,pts,out]=process.argv;const b=await chromium.launch({channel:"chrome",headless:true,args:["--use-angle=metal","--enable-gpu","--ignore-gpu-blocklist"]});
const p=await b.newPage({viewport:{width:1920,height:1080}});await p.goto("http://localhost:"+port);await p.waitForTimeout(4500);
for(const [x,y,n] of JSON.parse(pts)){await p.mouse.move(x,y);await p.waitForTimeout(200);await p.mouse.click(x,y);await p.waitForTimeout(2200);console.log(n,(await p.innerText("body")).replace(/\n+/g," | ").slice(0,150));await p.screenshot({path:`${out}-${n}.png`})}await b.close();
