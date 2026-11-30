import { defineConfig, devices } from "@playwright/test";
import { resolve } from "node:path";

import { adminStatePath } from "../helpers/drive";

const baseURL = process.env.BASE_URL ?? "http://slides.localhost:8086";
const isCI = !!process.env.CI;
const browser = { ...devices["Desktop Chrome"], channel: process.env.E2E_BROWSER_CHANNEL };

export default defineConfig({
	testDir: "./specs",
	fullyParallel: true,
	forbidOnly: isCI,
	outputDir: resolve(__dirname, "test-results"),
	retries: isCI ? 2 : 0,
	workers: 2,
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
		video: "on-first-retry",
		screenshot: "only-on-failure",
		viewport: { width: 1440, height: 900 },
		actionTimeout: 15_000,
		navigationTimeout: 30_000,
	},
	projects: [
		// The destructive journey requires a disposable site and explicit opt-in.
		{
			name: "chromium",
			use: browser,
			testIgnore: /empty-trash\.spec\.ts/,
		},
		{ name: "empty-trash", use: browser, testMatch: /empty-trash\.spec\.ts/ },
	],
	globalSetup: "../global-setup.ts",
});
