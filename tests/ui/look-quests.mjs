// Quest rewards in the middle of the tree: what a build without them shows, taking them all, and the choice
// at one that has options. Give it a build from before Path of Building 0.27.0.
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
console.log(await shot("70-quests-missing"));
await clickText("Take them");
await sleep(2500);
// The search takes us to the middle of the tree.
await page.type(".tree-search input", "Karui Lesson");
await page.keyboard.press("Enter");
await sleep(900);
const box = await (await page.$(".tree-canvas")).boundingBox();
const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
await page.mouse.move(x, y);
await sleep(900);
console.log(await shot("71-quests-tooltip"));
await page.mouse.click(x, y);
await sleep(500);
console.log(await shot("72-quests-choice"));
const options = await page.$$(".chooser button.option");
console.log(`${options.length} options`);
await options[0]?.click();
await sleep(1500);
console.log((await page.$eval(".tree-corner", (element) => element.textContent)).slice(0, 400));
console.log(await shot("73-quests-chosen"));
console.log(problems.length ? problems : "no problems");
await browser.close();
