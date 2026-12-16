// Opens a build, makes its item filter in the Share dialog and checks that the choices take effect.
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
await page.waitForSelector(".item-filter select", { timeout: 15000 });
// What the server sends is what the download holds.
let answer;
page.on("response", (response) => {
	if (/\/filter$/.test(response.url())) answer = response.json().catch(() => undefined);
});
const make = async () => {
	answer = undefined;
	await clickText("Make the filter", ".item-filter button");
	await page.waitForFunction(() => [...document.querySelectorAll(".item-filter button")].some((button) => button.textContent.startsWith("Download")), { timeout: 30000 });
	return await answer;
};
const look = async (name) => {
	await page.evaluate(() => {
		document.querySelector(".item-filter details").open = true;
		document.querySelector(".item-filter").scrollIntoView();
	});
	await sleep(300);
	console.log(await shot(name));
};
const hidden = (filter) => (filter.file.match(/^Hide/gm) ?? []).length;
const first = await make();
console.log("base:", JSON.stringify(first.base), "file:", first.fileName, Math.round(first.file.length / 1024), "KB, marks:", first.marks.length);
await look("90-filter");
const [base, others] = await page.$$(".item-filter select");
await others.select("show");
console.log("a new choice takes the old file away:", !(await page.$$eval(".item-filter button", (list) => list.some((button) => button.textContent.startsWith("Download")))));
const second = await make();
console.log("hides less:", hidden(second) < hidden(first));
await base.select("own");
await sleep(200);
const field = await page.$(".item-filter input[placeholder]");
await field.click({ clickCount: 3 });
await field.type("My loot.filter");
const third = await make();
console.log("own filter:", third.file.includes('Import "My loot.filter"'), Math.round(third.file.length / 1024), "KB");
await look("91-filter-own");
await page.setViewport({ width: 420, height: 860 });
await sleep(400);
await look("92-filter-narrow");
console.log("too wide on a phone:", await page.evaluate(() => document.documentElement.scrollWidth > innerWidth));
console.log("problems:", problems);
await browser.close();
