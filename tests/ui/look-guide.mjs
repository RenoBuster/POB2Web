// Opens a build with stages, switches a stage, reads and writes notes and makes the in-game guide.
import { readFileSync } from "node:fs";
import { open, BASE } from "./browser.mjs";
const { browser, page, problems, shot, sleep, clickText } = await open();
const go = async (file) => {
	await page.goto(BASE, { waitUntil: "networkidle0" });
	await page.evaluate((text) => {
		const area = document.querySelector("textarea");
		Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(area, text);
		area.dispatchEvent(new Event("input", { bubbles: true }));
	}, readFileSync(file, "utf8"));
	await clickText("Import", "button.primary");
	await page.waitForSelector(".tree-canvas", { timeout: 30000 });
	await sleep(2500);
};
await go(process.argv[2]);
await clickText("Skills", ".tabs button");
await page.waitForSelector(".set-bar select", { timeout: 15000 });
console.log(await shot("80-stages"));
const stages = await page.$$eval(".set-bar select option", (list) => list.map((option) => [option.value, option.textContent]));
console.log("stages:", stages.map((entry) => entry[1]).join(" | "));
await page.select(".set-bar select", stages[1][0]);
await sleep(2500);
console.log(await shot("81-second-stage"));
await clickText("Edit note", ".note button");
await sleep(300);
console.log(await shot("82-note"));
await clickText("Cancel", ".note button");
await page.select(".set-bar select", stages.at(-1)[0]);
await sleep(2000);
await clickText("Items", ".tabs button");
await sleep(1200);
await clickText("Boots", ".split-list button");
await sleep(1500);
console.log(await shot("83-item-note"));
// A note in the tree: find an allocated passive under the pointer and click it with Shift.
await clickText("Tree", ".tabs button");
await clickText("Fit", ".tree-zoom button");
await sleep(800);
const box = await (await page.$(".tree-canvas")).boundingBox();
let noted = false;
for (let y = box.y + 120; y < box.y + box.height - 60 && !noted; y += 9) {
	for (let x = box.x + 160; x < box.x + box.width - 60 && !noted; x += 9) {
		const over = await page.evaluate(() => document.querySelector(".tree-canvas").style.cursor === "pointer");
		await page.mouse.move(x, y);
		if (!over) continue;
		await page.keyboard.down("Shift");
		await page.mouse.click(x, y);
		await page.keyboard.up("Shift");
		await sleep(400);
		noted = Boolean(await page.$(".chooser.noting textarea"));
	}
}
if (noted) {
	await page.type(".chooser.noting textarea", "Take this early.");
	console.log(await shot("85-passive-note"));
	await clickText("Save note", ".chooser.noting button");
	await sleep(1500);
}
console.log("note at a passive:", noted);
await clickText("Share", "button");
await page.waitForSelector(".guide button.primary", { timeout: 15000 });
await clickText("Make the guide", ".guide button");
await page.waitForFunction(() => [...document.querySelectorAll(".guide button")].some((button) => button.textContent.startsWith("Download")), { timeout: 60000 });
await page.evaluate(() => { document.querySelector(".guide details").open = true; document.querySelector(".dialog.share").scrollTo(0, 260); });
await sleep(400);
console.log(await shot("84-guide"));
console.log("download:", await page.$$eval(".guide button", (list) => list.map((button) => button.textContent).join(" | ")));
console.log("problems:", problems);
await browser.close();
