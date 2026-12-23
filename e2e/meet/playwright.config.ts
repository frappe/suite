import { defineConfig, devices } from "@playwright/test";
import { resolve } from "node:path";

const baseURL = process.env.BASE_URL ?? "http://localhost:8098";
const isCI = !!process.env.CI;

export default defineConfig({
	testDir: "./specs",
	fullyParallel: true,
	forbidOnly: isCI,
	outputDir: resolve(__dirname, "test-results"),
	retries: isCI ? 2 : 0,
	workers: isCI ? 2 : 1,
	maxFailures: undefined,
	timeout: isCI ? 90_000 : 60_000,
	expect: {
		timeout: 10_000,
	},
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
		trace: "on-first-retry",
		video: "on-first-retry",
		screenshot: "only-on-failure",
		viewport: { width: 1440, height: 900 },
		actionTimeout: 15_000,
		navigationTimeout: 30_000,
	},
	projects: [
		{
			name: "chromium",
			use: {
				...devices["Desktop Chrome"],
				...(process.env.E2E_CHROME_PATH ? {} : { channel: "chrome" as const }),
				launchOptions: {
					...(process.env.E2E_CHROME_PATH ? { executablePath: process.env.E2E_CHROME_PATH } : {}),
					args: [
						"--use-fake-ui-for-media-stream",
						"--use-fake-device-for-media-stream",
						"--allow-insecure-localhost",
						"--autoplay-policy=no-user-gesture-required",
						...(process.env.E2E_CHROME_ARGS ?? "").split(" ").filter(Boolean),
						`--unsafely-treat-insecure-origin-as-secure=${baseURL}`,
					],
				},
				permissions: ["camera", "microphone"],
			},
		},
		{
			name: "firefox",
			use: {
				...devices["Desktop Firefox"],
				launchOptions: {
					firefoxUserPrefs: {
						"media.peerconnection.ice.obfuscate_host_addresses": false,
						"media.peerconnection.ice.loopback": true,
						"media.navigator.permission.disabled": true,
						"media.navigator.streams.fake": true,
						"media.navigator.video.default_width": 320,
						"media.navigator.video.default_height": 240,
						"media.navigator.video.default_fps": 10,
						"layout.frame_rate": 20,
						"media.autoplay.default": 0,
					},
				},
			},
		},
	],
	globalSetup: "./global-setup.ts",
});
