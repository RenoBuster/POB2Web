// Imports a build given as a file path (code or XML) and walks through the tree view.
import { readFileSync } from "node:fs";
import { open, BASE } from "./browser.mjs";

const source = process.argv[2];
const { browser, page, problems, shot, sleep, clickText } = await open();
await page.goto(BASE, { waitUntil: "networkidle0" });
await page.evaluate((text) => {
	const area = document.querySelector("textarea");
	const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
	setter.call(area, text);
	area.dispatchEvent(new Event("input", { bubbles: true }));
}, readFileSync(source, "utf8"));
await clickText("Importieren");
await page.waitForSelector(".tree-canvas", { timeout: 30000 });
await sleep(3000);
console.log(await shot("10-imported"));
const box = await (await page.$(".tree-canvas")).boundingBox();
const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
await page.mouse.move(cx, cy);
for (let i = 0; i < 5; i++) { await page.mouse.wheel({ deltaY: -300 }); await sleep(60); }
await sleep(600);
console.log(await shot("11-zoomed"));
// hover whatever node is nearest to a few probe points until a tooltip shows
for (const [dx, dy] of [[0, 0], [40, 30], [-60, 20], [80, -40], [-30, -70], [120, 60], [-120, -30]]) {
	await page.mouse.move(cx + dx, cy + dy);
	await sleep(500);
	if (await page.$(".tree-tip")) break;
}
await sleep(500);
console.log(await shot("12-hover"));
console.log(problems.join("\n") || "no page problems");
await browser.close();
