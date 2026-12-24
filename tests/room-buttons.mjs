// roombuttons.mjs <port> <png> [button text to click first]
import {chromium} from "playwright";
const [,,port,png,first]=process.argv;const b=await chromium.launch({channel:"chrome",headless:true,args:["--use-angle=metal","--enable-gpu","--ignore-gpu-blocklist"]});
const p=await b.newPage({viewport:{width:1920,height:1080}});p.on("pageerror",e=>console.log("PAGEERR",String(e).slice(0,300)));p.on("console",m=>m.type()=="error"&&console.log("ERR",m.text().slice(0,200)));
await p.goto("http://localhost:"+port);await p.waitForTimeout(5000);if(first){await p.locator(first).first().click();await p.waitForTimeout(4000)}
console.log((await p.locator("button,a,[role=button]").evaluateAll(e=>e.map(x=>[x.getAttribute("aria-label"),x.title,x.innerText.trim().replace(/\n/g," ")].filter(Boolean).join(" / ")))).join("\n"));console.log("TEXT",(await p.innerText("body")).replace(/\n+/g," | ").slice(0,900));await p.screenshot({path:png});await b.close();
