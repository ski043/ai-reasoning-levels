// node room.mjs <NN> <port> '{"enter":sel?,"light":sel,"lightOn":sel?,"red":sel,"book":sel,"reset":sel?,"redShots":6,"gap":1700,"settle":6000}'
import {chromium} from "playwright";
const [,,nn,port,cfg]=process.argv, c=JSON.parse(cfg), out=`/Users/janmarshal/programmieren/model-testing/results/room-${nn}`;
const b=await chromium.launch({channel:"chrome",headless:true,args:["--use-angle=metal","--enable-gpu","--ignore-gpu-blocklist"]});
const errs=[], w=(p,ms)=>p.waitForTimeout(ms);
async function open(){const p=await b.newPage({viewport:{width:1920,height:1080}});p.setDefaultTimeout(30000);
 p.on("console",m=>m.type()==="error"&&errs.push(m.text()));p.on("pageerror",e=>errs.push(String(e)));
 const t=Date.now();await p.goto("http://localhost:"+port);await p.waitForLoadState("load");console.log("load ms",Date.now()-t);await w(p,3500);
 if(c.enter){await p.screenshot({path:`${out}/0-title.png`});for(const e of [c.enter].flat()){await p.locator(e).first().click();await w(p,c.enterWait??4000)}}return p}
const hit=async(p,q)=>{if(q[0]==="@"){const [x,y]=q.slice(1).split(",").map(Number);await p.mouse.click(x,y)}else await p.locator(q).first().click()};
const shot=(p,n)=>p.screenshot({path:`${out}/${n}.png`}), drag=async(p,dx)=>{await p.mouse.move(960,450);await p.mouse.down();await p.mouse.move(960+dx,450,{steps:15});await p.mouse.up();await w(p,1000)};
let fpsDone; const fpsReady=new Promise(r=>fpsDone=r);
async function views(){const p=await open();await shot(p,"1-enter");
 console.log("fps",await p.evaluate(()=>new Promise(r=>{let n=0,s=performance.now();const f=()=>{n++;performance.now()-s<3000?requestAnimationFrame(f):r(Math.round(n/3))};requestAnimationFrame(f)})));fpsDone();
 await hit(p,c.light);await w(p,1800);await shot(p,"4-lights-off");await hit(p,c.lightOn??c.light);await w(p,1800);await shot(p,"5-lights-on");
 for(const [n,q] of c.stops??[]){await p.locator(q).first().click();await w(p,2600);await shot(p,"3-"+n)}
 if(!c.stops) for(const k of["a","b","c"]){await drag(p,-550);await shot(p,"2-look-"+k)}
 if(c.reset){await hit(p,c.reset);await w(p,1500)}
 await hit(p,c.book);await w(p,2000);await shot(p,"8-booking")}
// c.near: walk to the button first (its selector), then press c.red
const press=async p=>{if(c.near){await hit(p,c.near);await w(p,c.nearWait??3500)}await hit(p,c.red)};
async function red(){const p=await open();await press(p);for(let i=1;i<=(c.redShots??6);i++){await w(p,c.gap??1700);await shot(p,"6-red-"+String(i).padStart(2,"0"))}
 await w(p,c.settle??6000);await shot(p,"6-red-after");await press(p);await w(p,c.again??3400);await shot(p,"7-red-again")}
// the surprise starts only after the fps number is taken, then both run at once
const safe=(n,f)=>f().catch(e=>console.log("FAIL",n,String(e).slice(0,300)));
await Promise.all([safe("views",views).finally(()=>fpsDone()),fpsReady.then(()=>safe("red",red))]);
console.log("errors",errs.slice(0,5)); await b.close();
