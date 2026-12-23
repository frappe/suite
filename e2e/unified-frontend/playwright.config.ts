import { defineConfig, devices } from "@playwright/test";
import { resolve } from "node:path";

import { adminStatePath } from "./helpers/drive";

const baseURL = process.env.BASE_URL ?? "http://slides.localhost:8086";
const isCI = !!process.env.CI;
const chromeExecutable = process.env.E2E_CHROME_PATH;
const parsedWorkers = Number.parseInt(process.env.PLAYWRIGHT_WORKERS ?? "", 10);
const workers = Number.isInteger(parsedWorkers) && parsedWorkers > 0 ? parsedWorkers : 2;

const args = (process.env.E2E_CHROME_ARGS ?? "").split(" ").filter(Boolean);
const browser = chromeExecutable
	? { ...devices["Desktop Chrome"], launchOptions: { executablePath: chromeExecutable, args } }
	: { ...devices["Desktop Chrome"], channel: "chrome" as const, launchOptions: { args } };

export default defineConfig({
	testDir: ".",
	fullyParallel: true,
	forbidOnly: isCI,
	outputDir: resolve(__dirname, "test-results"),
	retries: isCI ? 2 : 0,
	workers,
	timeout: isCI ? 90_000 : 60_000,
	expect: { timeout: 10_000 },
	reporter: isCI
		? [
				["list"],
				["github"],
				["html", { open: "never", outputFolder: resolve(__dirname, "playwright-report") }],
				["junit", { outputFile: resolve(__dirname, "results.xml") }],
			]
		: [
				["list"],
				["html", { open: "never", outputFolder: resolve(__dirname, "playwright-report") }],
			],
	use: {
		baseURL,
		storageState: adminStatePath,
		trace: "on-first-retry",
		video: "off",
		screenshot: "only-on-failure",
		viewport: { width: 1440, height: 900 },
		actionTimeout: 15_000,
		navigationTimeout: 30_000,
	},
	projects: [
		{ name: "shell", testDir: "./shell/specs", use: browser },
		{ name: "files", testDir: "./files/specs", testIgnore: /empty-trash\.spec\.ts/, use: browser },
		{ name: "empty-trash", testDir: "./files/specs", testMatch: /empty-trash\.spec\.ts/, use: browser },
		{ name: "home", testDir: "./home/specs", use: browser },
	],
	globalSetup: "./global-setup.ts",
});
