// Opens a build, connects an AI once through the panel (the mock model service must be running
// next to the server), chats on the page and applies the assistant's proposal.
import { readFileSync } from "node:fs";
import { open, BASE } from "./browser.mjs";

const source = process.argv[2];
const { browser, page, problems, shot, sleep, clickText } = await open();
await page.goto(BASE, { waitUntil: "networkidle0" });
await page.evaluate(() => {
	localStorage.removeItem("pob2.assistant");
	sessionStorage.removeItem("pob2.assistant");
	localStorage.setItem("pob2.advisor", "open");
});
await page.reload({ waitUntil: "networkidle0" });
await page.evaluate((text) => {
	const area = document.querySelector("textarea");
	Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(area, text);
	area.dispatchEvent(new Event("input", { bubbles: true }));
}, readFileSync(source, "utf8"));
await clickText("Import", "button.primary");
await page.waitForSelector(".advisor-settings", { timeout: 30000 });
await sleep(1500);
console.log(await shot("30-assistant-connect"));

// Connect once: service, address, key, then the model the service offers.
await page.select(".advisor-settings select", "custom");
const fields = await page.$$(".advisor-settings input:not([type=checkbox])");
// Pasted after the prefilled "https://", as people do; the field has to cope with that.
await fields[0].click();
await page.keyboard.press("End");
await fields[0].type("http://127.0.0.1:9911/v1");
await fields[1].type("test-key");
await clickText("Connect", ".advisor-settings button");
await sleep(1500);
console.log("after first Connect:", await page.$eval(".advisor-settings .legend, .advisor-settings .bad", (element) => element.textContent));
await fields[2].type("mock-model");
await clickText("Connect", ".advisor-settings button");
await page.waitForSelector(".starters", { timeout: 15000 });
console.log("connected, header shows:", await page.$eval(".advisor-head .linked", (element) => element.textContent));
console.log(await shot("31-assistant-ready"));

await clickText("What should I take next?", ".starters button");
await page.waitForSelector(".card.proposal", { timeout: 60000 });
await sleep(1500);
console.log(await shot("32-assistant-proposal"));
await clickText("Apply", ".card.proposal button");
await sleep(2000);
console.log("proposal state:", await page.$eval(".card.proposal", (element) => element.className));

// Nothing of the conversation may be kept in the browser's storage, only the connection.
const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
console.log(stored.includes("What should I take next") || stored.includes("Which passives") ? "PROBLEM: conversation text found in browser storage" : "conversation is not in browser storage");
console.log(problems.join("\n") || "no page problems");
await browser.close();
