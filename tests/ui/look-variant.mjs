// Looks at a preview site: the notice on the start page with its list of changes, and the label in a build.
import { open, BASE } from "./browser.mjs";
const { browser, page, problems, shot, sleep } = await open();
await page.goto(BASE, { waitUntil: "networkidle0" });
await sleep(500);
console.log(await shot("70-variant-start"));
await page.click(".variant-notice summary");
await sleep(300);
console.log(await shot("71-variant-changes"), await page.$$eval(".variant-notice tr", (rows) => rows.length), "changes listed");
await page.click(".build-open.preset");
await page.waitForSelector(".variant-tag", { timeout: 30000 });
await sleep(2000);
console.log(await shot("72-variant-build"));
console.log("problems:", problems);
await browser.close();
