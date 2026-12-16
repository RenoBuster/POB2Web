// Opens a build, makes the search texts in the Share dialog and checks levels, copying and the list.
import { readFileSync } from "node:fs";
import { open, BASE } from "./browser.mjs";
const { browser, page, problems, shot, sleep, clickText } = await open();
await page.goto(BASE, { waitUntil: "networkidle0" });
await page.evaluate((text) => {
	const area = document.querySelector("textarea");
	Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(area, text);
	area.dispatchEvent(new Event("input", { bubbles: true }));
}, readFileSync(process.argv[2], "utf8"));
await clickText("Import", "button.primary");
await page.waitForSelector(".tree-canvas", { timeout: 30000 });
await sleep(2000);
await clickText("Share", "button");
await page.waitForSelector(".highlights button", { timeout: 15000 });
const started = Date.now();
await clickText("Make the search texts", ".highlights button");
await page.waitForSelector(".search-text code", { timeout: 180000 });
console.log("measured in", Math.round((Date.now() - started) / 1000), "s");
const texts = () => page.$$eval(".search-text", (list) => list.map((entry) => `${entry.querySelector("b").textContent}: ${entry.querySelector("code").textContent.length} letters`));
const options = await page.$$eval(".highlights select option", (list) => list.map((option) => option.textContent)).catch(() => []);
console.log("levels:", options.join(" | ") || "one");
for (let index = 0; index < Math.max(options.length, 1); index++) {
	if (options.length > 0) await page.select(".highlights select", String(index));
	await sleep(150);
	console.log(" ", options[index] ?? "", (await texts()).join(", "));
}
await page.evaluate(() => {
	document.querySelector(".highlights details").open = true;
	document.querySelector(".highlights").scrollIntoView();
});
await clickText("Copy", ".search-text button");
await sleep(300);
console.log("copied:", await page.$$eval(".search-text button", (list) => list[0].textContent));
console.log(await shot("95-highlight"));
await page.evaluate(() => document.querySelector(".highlights details").scrollIntoView());
await sleep(200);
console.log(await shot("96-highlight-list"));
await page.setViewport({ width: 390, height: 844 });
await sleep(400);
console.log("too wide on a phone:", await page.evaluate(() => document.querySelector(".dialog.share").scrollWidth > document.querySelector(".dialog.share").clientWidth + 1));
console.log(await shot("97-highlight-phone"));
console.log("problems:", JSON.stringify(problems));
await browser.close();
