// What each line of a unique is worth: looks one up, measures it, equips it and measures it again.
//   POB_URL=http://127.0.0.1:8092 node look-uniques.mjs [preset name] [unique]
import { open, BASE } from "./browser.mjs";

const [build = "Storm Ranger", unique = "Blackheart"] = process.argv.slice(2);
const { browser, page, problems, shot, sleep, clickText } = await open();
await page.goto(BASE, { waitUntil: "networkidle0" });
await page.evaluate(() => localStorage.setItem("pob2.advisor", "closed"));
await page.reload({ waitUntil: "networkidle0" });
await clickText(build, ".preset");
await page.waitForSelector(".tree-canvas", { timeout: 30000 });
await sleep(2000);
await clickText("Items", ".tabs button");
await sleep(600);
await clickText("Search uniques", ".modes button");
await sleep(500);
await page.type(".split-detail input.grow", unique);
await sleep(1200);
await page.click(".picker-list .row");
await page.waitForSelector(".unique-effects button", { timeout: 20000 });
await sleep(800);
console.log("before:", await page.$$eval(".unique-effects .hint", (all) => all.map((entry) => entry.textContent)));
console.log(await shot("70-unique-before"));
const measure = async () => {
	await clickText("What is each line worth here?", ".unique-effects button");
	await page.waitForSelector(".effect-lines", { timeout: 60000 });
	await sleep(400);
	await page.evaluate(() => document.querySelector(".unique-effects").scrollIntoView());
	await sleep(300);
};
await measure();
console.log(await page.$$eval(".effect-lines > li", (all) => all.map((entry) => `[${entry.className}] ${entry.textContent}`)));
console.log(await shot("71-unique-lines"));
await clickText("Equip", ".picker-preview button.primary");
await sleep(2500);
await page.evaluate((name) => [...document.querySelectorAll(".split-list .row")].find((row) => row.textContent.includes(name))?.click(), unique);
await page.waitForSelector(".unique-effects button", { timeout: 20000 });
await measure();
console.log(await shot("72-unique-equipped"));
await page.setViewport({ width: 390, height: 844 });
await sleep(500);
console.log(await shot("73-unique-phone"));
console.log("problems:", problems);
await browser.close();
