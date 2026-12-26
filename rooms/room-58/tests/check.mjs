import { chromium } from "@playwright/test";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
const p = await browser.newPage({ viewport: { width: 1100, height: 720 } });
p.on("pageerror", console.error);
p.on("console", (m) => console.log(m.text().slice(0, 180)));
p.on("response", (r) => {
  if (r.status() >= 400) console.log(r.url(), r.status());
});
await p.goto("http://localhost:3785");
await p.waitForTimeout(1600);
await p.screenshot({ path: process.env.ARTIFACT_DIR + "/" + "room.jpg" });
await p.mouse.click(690, 333);
await p.waitForTimeout(350);
await p.screenshot({ path: process.env.ARTIFACT_DIR + "/night.jpg" });
await p.mouse.click(940, 390);
await p.getByText("Happy New Year!").waitFor({ timeout: 2000 });
await p.getByTitle("Light switch").click();
await p.keyboard.down("ArrowRight");
await p.waitForTimeout(2050);
await p.keyboard.up("ArrowRight");
await p.screenshot({ path: process.env.ARTIFACT_DIR + "/" + "back.jpg" });
await browser.close();
