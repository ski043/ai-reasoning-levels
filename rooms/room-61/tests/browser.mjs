// Optional end-to-end tests for a desktop with Chrome installed.
// TEST_BROWSER=1 npm test runs these against an isolated production server.
import { chromium } from "playwright-core"
import assert from "node:assert/strict"

const base = process.env.TEST_URL
if (!base) throw Error("Run TEST_BROWSER=1 npm test")
const browser = await chromium.launch({ channel: "chrome", headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
const errors = []
await page.route(base + "/test-host", (route) =>
  route.fulfill({
    contentType: "text/html",
    body: '<!DOCTYPE html><link rel="icon" href="data:,"><body style="margin:0"><iframe src="/" style="display:block;width:100vw;height:100vh;border:none"></iframe></body>',
  }),
)
page.on("pageerror", (error) => errors.push(error.message))
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(msg.text())
})
const frame = page.frameLocator("iframe")
const get = (name) => frame.getByRole("button", { name, exact: true })
const click = (name) => get(name).click({ timeout: 5000 })
const see = (name) => frame.getByText(name, { exact: true }).first().waitFor({ timeout: 5000 })

async function load() {
  await page.goto(base + "/test-host")
  await frame.locator("main.ready").waitFor({ timeout: 15000 })
}
try {
  await load()
  await click("Turn on sound")
  await click("Mute sound")
  await page.mouse.click(269, 345)
  await get("Turn on lights").waitFor({ timeout: 1500 })
  await page.mouse.move(940, 350)
  await page.mouse.down()
  await page.mouse.move(643, 362, { steps: 12 })
  await page.mouse.up()
  await page.waitForTimeout(200)
  await page.mouse.click(820, 376)
  await get("Turn off lights").waitFor({ timeout: 2000 })
  await click("Balcony")
  await see("Back to suite")
  await page.waitForTimeout(660)
  await click("Back to suite")
  await see("Balcony")
  await page.waitForTimeout(2100)
  await page.mouse.click(1094, 458)
  await see("Happy New Year")
  await frame.getByText("Happy New Year").waitFor({ state: "detached", timeout: 22000 })
  await page.mouse.click(1094, 458)
  await see("Happy New Year")
  await page.keyboard.down("w")
  await see("Back to suite")
  await page.keyboard.up("w")
  console.log("Embedded room, lights, sound, movement, balcony and red button replay passed.")
  await page.setViewportSize({ width: 1366, height: 768 })
  await click("Book a stay")
  await frame.getByLabel("Guest name").fill("Jane Doe")
  await click("Hold room")
  await see("Room on hold")
  await click("Confirm booking")
  await see("Stay confirmed")
  await click("New stay")
  await frame.getByLabel("Guest name").fill("John Doe")
  await click("Join waiting list")
  await see("On the waiting list")
  const two = await frame.locator("code").first().textContent()
  await click("My stays")
  await frame.getByText("Jane Doe").click({ timeout: 3000 })
  await click("Change dates")
  const target = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  await frame.getByLabel("Check-in", { exact: true }).fill(target)
  await click("Save new dates")
  await see("Stay confirmed")
  await click("Cancel stay")
  await click("Confirm cancellation")
  await see("Stay cancelled")
  assert.equal((await (await fetch(base + "/api/bookings/" + two)).json()).status, "confirmed")
  await click("Close reservations")
  await load()
  await click("Book a stay")
  await click("My stays")
  await frame.getByText("John Doe").click({ timeout: 3000 })
  await see("Stay confirmed")
  await click("Cancel stay")
  await click("Confirm cancellation")
  await see("Stay cancelled")
  assert.deepEqual(errors, [])
  console.log("Reservation actions and automatic promotion in the browser passed.")
} catch (error) {
  console.error(errors)
  await page.screenshot({ path: ".testing/last-error.png" })
  throw error
} finally {
  await browser.close()
}
