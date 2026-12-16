// Opens a new build, switches the assistant to "Use my chat app (MCP)" and shows the panel.
import { open, BASE } from "./browser.mjs";

const { browser, page, problems, shot, sleep, clickText } = await open();
await page.goto(BASE, { waitUntil: "networkidle0" });
await page.evaluate(() => localStorage.setItem("pob2.advisor", "open"));
await page.waitForSelector(".class-card");
await clickText("Monk", ".class-card");
await sleep(200);
await clickText("Start build");
await page.waitForSelector(".advisor", { timeout: 30000 });
await sleep(1500);
await clickText("Use your chat app instead", ".advisor-settings button");
await sleep(3500);
console.log(await shot("40-connector"));
const url = await page.$eval("#connector-url", (element) => element.value);
console.log(/\/mcp\/[a-f0-9]{40}$/.test(url) ? "connector address shown" : `unexpected address: ${url}`);
console.log(problems.join("\n") || "no page problems");
await browser.close();
