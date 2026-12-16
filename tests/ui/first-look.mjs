import { open, BASE } from "./browser.mjs";

const { browser, page, problems, shot, sleep, clickText } = await open();
await page.goto(BASE, { waitUntil: "networkidle0" });
console.log(await shot("01-start"));
await clickText("Sorceress", ".class-card");
await sleep(200);
await page.select(".start-row select", "1");
await clickText("Build beginnen");
await page.waitForSelector(".tree-canvas");
await sleep(2500);
console.log(await shot("02-new-build"));
console.log(problems.join("\n") || "no page problems");
await browser.close();
