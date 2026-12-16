// Takes the pictures for the README again, into docs/images. Run it after the page has changed.
//   POB_URL=http://127.0.0.1:8092 node tests/ui/readme-shots.mjs [name,name]
// For "assistant", tests/mock-model.mjs has to run where the server runs (port 9911). It plays the model;
// what the cards show is calculated.
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { open, BASE } from "./browser.mjs";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const IMAGES = join(WEB, "docs", "images");
mkdirSync(IMAGES, { recursive: true });
const only = process.argv[2]?.split(",");
const { browser, page, problems, sleep, clickText } = await open();
const WINDOW = { width: 1200, height: 740, deviceScaleFactor: 1.5 };
await page.setViewport(WINDOW);

/** The whole window, or only one part of it. */
const keep = async (name, selector) => {
	const target = selector ? await page.$(selector) : page;
	await target.screenshot({ path: join(IMAGES, `${name}.webp`), type: "webp", quality: 82 });
	console.log(`${name}.webp`);
};

/** Opens a ready-made build, with or without the assistant next to it. */
const preset = async (name, assistant = false) => {
	await page.goto(BASE, { waitUntil: "networkidle0" });
	await page.evaluate((show) => {
		localStorage.removeItem("pob2.assistant");
		sessionStorage.removeItem("pob2.assistant");
		localStorage.setItem("pob2.advisor", show ? "open" : "closed");
	}, assistant);
	await page.goto("about:blank");
	await page.goto(BASE, { waitUntil: "networkidle0" });
	await clickText(name, ".preset");
	await page.waitForSelector(".tree-canvas", { timeout: 30000 });
	await sleep(3000);
};

const shots = {
	// A passive that is not taken yet, with what it would change.
	tree: async () => {
		await preset("Storm Ranger");
		const box = await (await page.$(".tree-canvas")).boundingBox();
		for (let y = 180; y < 520; y += 9) {
			for (let x = box.x + 60; x < box.x + box.width - 420; x += 9) {
				await page.mouse.move(x, y);
				if (!(await page.$(".tree-tip"))) continue;
				await sleep(700);
				const tip = await page.$eval(".tree-tip", (element) => ({ text: element.textContent, height: element.offsetHeight })).catch(() => ({ text: "", height: 0 }));
				// With the way there, a gain, and short enough to read.
				if (tip.text.includes("Allocating this node and all nodes leading to it") && tip.text.includes("Hit DPS (+") && tip.height < 430) {
					await keep("tree");
					return;
				}
			}
		}
		console.log("no passive with a gain found");
	},
	army: async () => {
		await preset("Vaal Guard Battery");
		await page.click(".combo-value");
		await page.waitForSelector(".dialog.combo", { timeout: 15000 });
		await sleep(2500);
		await keep("army", ".dialog.combo");
	},
	// The same build with its Strength passives switched to Intelligence, as after a change of gear.
	attributes: async () => {
		const xml = readFileSync(join(WEB, "presets", "vaal-guard-infernalist.xml"), "utf8");
		const short = xml.replace(/intNodes="([^"]*)" strNodes="([^"]*)"/, 'intNodes="$1,$2" strNodes=""');
		await page.goto(BASE, { waitUntil: "networkidle0" });
		await page.evaluate((text) => {
			localStorage.setItem("pob2.advisor", "closed");
			const area = document.querySelector("textarea");
			Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(area, text);
			area.dispatchEvent(new Event("input", { bubbles: true }));
		}, short);
		await clickText("Import", "button.primary");
		await page.waitForSelector(".tree-canvas", { timeout: 30000 });
		await sleep(2500);
		await clickText("Items", ".tabs button");
		await sleep(800);
		await clickText("Amulet", ".row");
		await sleep(1500);
		await keep("attributes");
	},
	assistant: async () => {
		await page.setViewport({ ...WINDOW, height: 1000 });
		await preset("Vaal Guard Battery", true);
		await page.select(".advisor-settings select", "custom");
		const fields = await page.$$(".advisor-settings input:not([type=checkbox])");
		await fields[0].click();
		await page.keyboard.press("End");
		await fields[0].type("http://127.0.0.1:9911/v1");
		await fields[1].type("test-key");
		await clickText("Connect", ".advisor-settings button");
		await sleep(1500);
		await fields[2].type("mock-model");
		await clickText("Connect", ".advisor-settings button");
		await page.waitForSelector(".starters", { timeout: 15000 });
		await page.type(".advisor textarea", "My minions die too fast. Which passive helps most?");
		await page.keyboard.press("Enter");
		await page.waitForSelector(".card.proposal", { timeout: 90000 }).catch(async (error) => {
			console.log("the assistant says:", await page.$eval(".advisor", (element) => element.textContent));
			throw error;
		});
		await sleep(3000);
		await page.$eval(".advisor-log", (log) => log.scrollTo(0, 0));
		await sleep(300);
		await keep("assistant");
		await page.setViewport(WINDOW);
	},
	guide: async () => {
		await preset("Vaal Guard Battery");
		await clickText("Share", ".bar-actions button");
		await sleep(800);
		await clickText("Make the guide", ".guide button");
		await page.waitForSelector(".guide-steps", { timeout: 180000 });
		await page.evaluate(() => {
			document.querySelector(".guide details").open = true;
			document.querySelector(".guide").scrollIntoView();
		});
		await sleep(500);
		await keep("guide", ".dialog.share");
	},
	search: async () => {
		await preset("Vaal Guard Battery");
		await clickText("Share", ".bar-actions button");
		await sleep(800);
		await clickText("Make the search texts", ".highlights button");
		await page.waitForSelector(".search-text code", { timeout: 180000 });
		const levels = await page.$$eval(".highlights select option", (list) => list.map((option) => option.value));
		await page.select(".highlights select", levels[levels.length - 1]);
		await sleep(300);
		await keep("search", ".highlights");
	},
};

for (const [name, take] of Object.entries(shots)) {
	if (!only || only.includes(name)) await take();
}
console.log(problems.join("\n") || "no page problems");
await browser.close();
