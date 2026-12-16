// Imports a build (file with a code or XML) and takes one screenshot per tab.
import { readFileSync } from "node:fs";
import { open, BASE } from "./browser.mjs";

const source = process.argv[2];
const only = process.argv[3]?.split(",");
const { browser, page, problems, shot, sleep, clickText } = await open();
await page.goto(BASE, { waitUntil: "networkidle0" });
await page.evaluate((text) => {
	const area = document.querySelector("textarea");
	Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(area, text);
	area.dispatchEvent(new Event("input", { bubbles: true }));
}, readFileSync(source, "utf8"));
await clickText("Import", "button.primary");
await page.waitForSelector(".tree-canvas", { timeout: 30000 });
await sleep(2500);

const steps = {
	skills: async () => {
		await clickText("Skills", ".tabs button");
		await sleep(900);
		console.log(await shot("20-skills"));
		await clickText("Add support gem");
		await sleep(1200);
		console.log(await shot("21-skills-picker"));
		await page.keyboard.press("Escape");
	},
	items: async () => {
		await clickText("Items", ".tabs button");
		await sleep(700);
		await clickText("Weapon 1", ".row");
		await sleep(1200);
		console.log(await shot("22-items"));
		await clickText("Search uniques");
		await sleep(900);
		await page.type(".split-detail input.grow", "life");
		await sleep(900);
		await page.click(".picker-list .row");
		await sleep(1000);
		console.log(await shot("23-items-unique"));
	},
	config: async () => {
		await clickText("Config", ".tabs button");
		await sleep(900);
		console.log(await shot("24-config"));
	},
	calcs: async () => {
		await clickText("Calcs", ".tabs button");
		await sleep(900);
		const cell = await page.$("button.cell");
		if (cell) await cell.click();
		await sleep(900);
		console.log(await shot("25-calcs"));
	},
	share: async () => {
		await clickText("Share", ".bar-actions button");
		await sleep(900);
		console.log(await shot("26-share"));
		await page.keyboard.press("Escape");
	},
};

for (const [name, run] of Object.entries(steps)) {
	if (only && !only.includes(name)) continue;
	try {
		await run();
	} catch (error) {
		console.log(`step ${name} failed: ${error.message}`);
		console.log(await shot(`fail-${name}`));
	}
}
console.log(problems.join("\n") || "no page problems");
await browser.close();
