// Starts the locally installed Chrome without a window, for screenshots and click-through checks.
// Usage in a scenario file:  import { open } from "./browser.mjs"
import puppeteer from "puppeteer-core";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const CANDIDATES = [
	process.env.CHROME_PATH,
	"C:/Program Files/Google/Chrome/Application/chrome.exe",
	"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
	"/usr/bin/chromium",
	"/usr/bin/google-chrome",
].filter(Boolean);

export const BASE = process.env.POB_URL ?? "http://127.0.0.1:5183";
export const OUT = process.env.POB_SHOTS ?? join(tmpdir(), "pob2-shots");

export async function open({ width = 1440, height = 900 } = {}) {
	const executablePath = CANDIDATES.find((path) => existsSync(path));
	if (!executablePath) throw new Error("No Chrome or Edge found. Set CHROME_PATH.");
	mkdirSync(OUT, { recursive: true });
	const browser = await puppeteer.launch({
		executablePath,
		headless: true,
		userDataDir: join(OUT, "profile"),
		args: ["--no-first-run", "--no-default-browser-check", "--disable-extensions", `--window-size=${width},${height}`],
		defaultViewport: { width, height, deviceScaleFactor: 1 },
	});
	const page = await browser.newPage();
	const problems = [];
	page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
	page.on("console", (message) => {
		if (message.type() === "error") problems.push(`console: ${message.text()}`);
	});
	page.on("requestfailed", (request) => problems.push(`request failed: ${request.url()}`));
	const shot = async (name) => {
		const path = join(OUT, `${name}.png`);
		await page.screenshot({ path });
		return path;
	};
	const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
	const clickText = async (text, selector = "button") => {
		const handle = await page.evaluateHandle(
			(wanted, css) => [...document.querySelectorAll(css)].find((element) => element.textContent.trim().includes(wanted)),
			text,
			selector,
		);
		const element = handle.asElement();
		if (!element) throw new Error(`nothing to click with text "${text}"`);
		await element.click();
	};
	return { browser, page, problems, shot, sleep, clickText };
}
