// room-views.mjs <port> <out prefix> '{"views":["Overview",...],"red":"css","during":["Tree"],"gap":3500}'
// Saves <prefix>-v<i>.png for each viewpoint button, and <prefix>-r<i>.png from each "during" viewpoint after pressing red. Run where playwright is installed.
import {createRequire} from "module";const {chromium}=createRequire(process.cwd()+"/x.js")("playwright");
const [,,port,out,cfg]=process.argv,C=JSON.parse(cfg);
const b=await chromium.launch({channel:"chrome",headless:true,args:["--use-angle=metal","--enable-gpu","--ignore-gpu-blocklist"]});
const p=await b.newPage({viewport:{width:1920,height:1080}});p.setDefaultTimeout(5000);await p.goto("http://localhost:"+port);await p.waitForTimeout(3000);
const go=n=>p.locator("button").filter({hasText:n}).last().click();
for(const [i,n] of (C.views??[]).entries()){await go(n);await p.waitForTimeout(2200);await p.screenshot({path:`${out}-v${i}.png`})}
if(C.during){await p.locator(C.red).first().click();for(const [i,n] of C.during.entries()){await go(n);await p.waitForTimeout(C.gap??3500);await p.screenshot({path:`${out}-r${i}.png`})}}
await b.close();
