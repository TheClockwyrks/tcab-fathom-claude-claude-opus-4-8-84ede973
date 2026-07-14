import { chromium } from "playwright";
import { startServer } from "./server.mjs";

const { server, base } = await startServer(new URL("../dist", import.meta.url).pathname);
console.log("serving at", base);

const browser = await chromium.launch({ args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });

const consoleErrors = [];
const failed = [];
page.on("console", (m) => {
  if (m.type() === "error") consoleErrors.push(m.text());
});
page.on("pageerror", (e) => consoleErrors.push("pageerror: " + e.message));
page.on("requestfailed", (r) => failed.push(r.url() + " :: " + (r.failure()?.errorText || "")));
page.on("response", (r) => {
  if (r.status() >= 400) failed.push(r.url() + " :: HTTP " + r.status());
});

await page.goto(base, { waitUntil: "networkidle" });
await page.waitForTimeout(1500);

await page.screenshot({ path: new URL("../proof/_smoke_title.png", import.meta.url).pathname });

console.log("console errors:", consoleErrors.length);
consoleErrors.forEach((e) => console.log("  ERR", e));
console.log("failed/4xx requests:", failed.length);
failed.forEach((f) => console.log("  404", f));

await browser.close();
server.close();
process.exit(consoleErrors.length || failed.length ? 1 : 0);
