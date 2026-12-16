// The advice about Strength, Dexterity and Intelligence: an item brings Strength, then a requirement is missed.
//   POB_URL=http://127.0.0.1:8092 node look-attributes.mjs <build.xml>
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
await sleep(2500);
console.log(await shot("60-tree-before"));

// A build that misses a requirement: what the page says, and what the button does.
if (await page.$(".attribute-hint.open")) {
	await clickText("Items", ".tabs button");
	await sleep(1000);
	console.log(await shot("62-items-short"));
	await clickText("Switch", ".split-list .attribute-hint button");
	await sleep(2000);
	console.log(await shot("63-items-switched"));
}

const equip = async (text) => {
	await clickText("Items", ".tabs button");
	await sleep(700);
	await clickText("Paste from game", ".modes button");
	await sleep(400);
	await page.evaluate((value) => {
		const area = document.querySelector(".split-detail textarea");
		Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(area, value);
		area.dispatchEvent(new Event("input", { bubbles: true }));
	}, text);
	await sleep(1500);
	await clickText("Equip", ".split-detail button");
	await sleep(1500);
};
const AMULET = (line) => `Rarity: RARE\nTest Choker\nLunar Amulet\n--------\nItem Level: 80\n--------\n${line}`;
await equip(AMULET("+30 to Strength"));
await clickText("Tree", ".tabs button");
await sleep(1200);
console.log(await shot("61-tree-strength-from-items"));
console.log(await page.$$eval(".attribute-hint", (all) => all.map((entry) => entry.textContent)));
console.log("problems:", problems);
await browser.close();
