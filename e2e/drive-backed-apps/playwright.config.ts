import { resolve } from "node:path";
import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.BASE_URL ?? "http://drive-layer.localhost:8084";
const isCI = !!process.env.CI;
const chromeExecutable = process.env.E2E_CHROME_PATH;

if (!isCI && !process.env.E2E_TEST_API_URL) {
	const url = new URL(baseURL);
	url.port = "8094";
	process.env.E2E_TEST_API_URL = url.origin;
}
const testApiUrl = process.env.E2E_TEST_API_URL;
const benchPath = resolve(process.env.E2E_BENCH_PATH ?? resolve(__dirname, "../../../.."));
const testApiServer =
	testApiUrl && testApiUrl !== baseURL
		? {
				url: new URL("/api/method/suite.drive.e2e_api.provision_users", testApiUrl).href,
				command: `${resolve(benchPath, "env/bin/python")} -m frappe.utils.bench_helper frappe serve --port ${new URL(testApiUrl).port || "80"} --noreload`,
				cwd: resolve(benchPath, "sites"),
				env: { ...process.env, DEV_SERVER: "1" },
				reuseExistingServer: true,
				timeout: 120_000,
				gracefulShutdown: { signal: "SIGTERM" as const, timeout: 5_000 },
			}
		: undefined;

const launchOptions = { args: ["--unsafely-treat-insecure-origin-as-secure=" + baseURL] };

function chromeChoice() {
	if (chromeExecutable) {
		return { launchOptions: { ...launchOptions, executablePath: chromeExecutable } };
	}

	return { channel: "chrome", launchOptions };
}

const browser = { ...devices["Desktop Chrome"], ...chromeChoice() };

const config = defineConfig({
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
		: [["list"], ["html", { open: "never", outputFolder: resolve(__dirname, "playwright-report") }]],
	use: {
		baseURL,
		trace: "on-first-retry",
		video: "off",
		screenshot: "only-on-failure",
		viewport: { width: 1440, height: 900 },
		actionTimeout: 15_000,
		navigationTimeout: 30_000,
	},
	projects: [
		{
			name: "collab-gates",
			use: browser,
			testMatch: /collab-gates\.spec\.ts/,
		},
		{
			name: "chromium",
			use: browser,
			testIgnore: /(collab-gates|open-time)\.spec\.ts/,
		},
		{
			name: "open-time",
			use: browser,
			testMatch: /open-time\.spec\.ts/,
			dependencies: ["collab-gates", "chromium"],
		},
	],
	globalSetup: "./global-setup.ts",
	globalTeardown: "./global-teardown.ts",
});

if (testApiServer) config.webServer = testApiServer;
export default config;
