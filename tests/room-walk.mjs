// room-walk.mjs <port> <out prefix> '[["click","css"],["key","w",2500],["drag",-300,0],["wait",1000],["shot","balcony"]]'
// Plays a list of steps in a room, for example to walk out onto the balcony. Run where playwright is installed.
import {createRequire} from "module";const {chromium}=createRequire(process.cwd()+"/x.js")("playwright");
const [,,port,out,steps]=process.argv;
const b=await chromium.launch({channel:"chrome",headless:true,args:["--use-angle=metal","--enable-gpu","--ignore-gpu-blocklist"]});
const p=await b.newPage({viewport:{width:1920,height:1080}});p.setDefaultTimeout(8000);p.on("pageerror",e=>console.log("PAGEERR",String(e).slice(0,300)));
p.on("console",m=>/PICTURE/.test(m.text())&&console.log(new Date().toTimeString().slice(0,8),out.split("/").pop(),m.text()));
await p.addInitScript(()=>{for(const [e,n] of [["webglcontextlost","LOST"],["webglcontextrestored","BACK"]])addEventListener(e,()=>console.log("PICTURE "+n),true)});
await p.goto("http://localhost:"+port);await p.waitForTimeout(4000);
const wait=ms=>p.waitForTimeout(ms);
const run={click:async s=>s[0]==="@"?p.mouse.click(...s.slice(1).split(",").map(Number)):p.locator(s).first().click(),
 key:async(k,ms=0)=>{for(const c of k.split("+"))await p.keyboard.down(c);await wait(ms);for(const c of k.split("+"))await p.keyboard.up(c)},
 drag:async(x,y=0)=>{await p.mouse.move(960,500);await p.mouse.down();await p.mouse.move(960+x,500+y,{steps:15});await p.mouse.up();await wait(700)},
 wait,shot:n=>p.screenshot({path:`${out}/${n}.png`}),text:async()=>console.log((await p.innerText("body")).replace(/\n+/g," | ").slice(0,700))};
for(const [k,...a] of JSON.parse(steps))try{await run[k](...a)}catch(e){console.log("FAIL",k,a,String(e).slice(0,150))}
await b.close();
