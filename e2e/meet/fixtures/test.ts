import { readFileSync } from "node:fs";
import {
	expect,
	test as base,
	type Browser,
	type BrowserContext,
	type Page,
} from "@playwright/test";
import { MEDIA_FAULT_SCRIPT, STUB_MEDIA_SCRIPT } from "./media";
import { loginViaApi } from "../../shared/auth";
import {
	clearMeetingRateLimits,
	createMeetingViaApi,
	type MeetingType,
} from "../helpers/meeting";
import { meetHost } from "../helpers/auth";
import { isFlockBackend } from "../helpers/backend";

const isCI = !!process.env.CI;
const previewTimeout = isCI ? 45_000 : 20_000;
const meetingReadyTimeout = isCI ? 60_000 : 20_000;
const baseURL = process.env.BASE_URL ?? "http://localhost:8098";

function appUrl(pathname: string): string {
	return new URL(pathname, baseURL).toString();
}

declare global {
	interface Window {
		meet_media_routing?: boolean;
	}
}

async function gotoAppPage(page: Page, pathname: string): Promise<void> {
	const url = appUrl(pathname);
	const response = await page.goto(url);
	if (!response || response.ok()) {
		if (isFlockBackend && pathname.startsWith("/meet/")) {
			const routing = await page.evaluate(() => window.meet_media_routing);
			if (routing !== true) {
				throw new Error(`Expected window.meet_media_routing === true on flock backend, got ${String(routing)}`);
			}
		}
		return;
	}

	const traceback = (
		await page.locator(".error-content").textContent().catch(() => "")
	)?.trim();
	throw new Error(
		`${url} returned HTTP ${response.status()}${traceback ? `\n${traceback}` : ""}`,
	);
}

interface Participant {
	context: BrowserContext;
	page: Page;
	joinAsGuest(meetingId: string, guestName: string): Promise<void>;
	joinAsHost(meetingId: string): Promise<void>;
}

interface TestFixtures {
	hostPage: Page;
	createMeeting: (meetingType?: MeetingType) => Promise<string>;
	createMeetingViaUi: (meetingType?: MeetingType) => Promise<string>;
	createParticipant: () => Promise<Participant>;
}

async function prepareContext(context: BrowserContext): Promise<void> {
	if (process.env.MEET_TEST_SFU_URL) {
		const endpoint = new URL(process.env.MEET_TEST_SFU_URL);
		if (
			!["http:", "https:"].includes(endpoint.protocol) ||
			!["127.0.0.1", "[::1]"].includes(endpoint.hostname) ||
			endpoint.username ||
			endpoint.password ||
			endpoint.pathname !== "/" ||
			endpoint.search ||
			endpoint.hash
		) {
			throw new Error("MEET_TEST_SFU_URL must be a loopback HTTP(S) origin");
		}
		await context.route(
			(url) =>
				url.origin === new URL(baseURL).origin &&
				/^\/api\/v2\/method\/suite\.meet\.api\.meeting\.(join_meeting|join_meeting_as_guest|refresh_sfu_token|refresh_guest_sfu_token|get_sfu_presence_preview_token|get_sfu_connection_details|get_approved_guest_connection_details)$/.test(url.pathname),
			async (route) => {
				const response = await route.fetch();
				if (
					!response.ok() ||
					!response.headers()["content-type"]?.includes("application/json")
				) {
					await route.fulfill({ response });
					return;
				}
				const body = await response.json();
				if (body.data && "sfu_url" in body.data) {
					body.data.sfu_url = endpoint.origin;
					body.data.sfu_port = Number(
						endpoint.port || (endpoint.protocol === "https:" ? 443 : 80),
					);
				}
				await route.fulfill({ response, json: body });
			},
		);
	}
	await context.addInitScript({
		content: `${STUB_MEDIA_SCRIPT}\n${MEDIA_FAULT_SCRIPT}`,
	});
	if (context.browser()?.browserType().name() !== "firefox") {
		await context.grantPermissions(["camera", "microphone"]);
	}
}

async function waitForMeetingReady(page: Page): Promise<void> {
	await page.getByTestId("meeting-layout").waitFor({
		state: "visible",
		timeout: meetingReadyTimeout,
	});
	await expect(page.getByRole("toolbar", { name: "Meeting controls" })).toBeVisible();
	await expect(page.getByRole("button", { name: "End call" })).toBeVisible();
}

async function joinFromPreview(page: Page): Promise<void> {
	const preview = page.getByRole("heading", { name: "Ready to join?" });
	const meetingLayout = page.getByTestId("meeting-layout");
	const joinButton = page.getByRole("button", {
		name: /^(Join meeting|Switch here)$/,
	});

	await expect(preview.or(meetingLayout)).toBeVisible({ timeout: previewTimeout });

	if (
		!(await meetingLayout.isVisible().catch(() => false)) &&
		(await preview.isVisible().catch(() => false))
	) {
		await joinButton.waitFor({ state: "visible", timeout: previewTimeout });
		await expect(joinButton).toBeEnabled({ timeout: previewTimeout });
		await expect(page.getByTestId("participant-tile-preview-local-user"))
			.toHaveAttribute("data-video-enabled", "true", { timeout: 5_000 })
			.catch(() => {});
		try {
			const [entered] = await Promise.all([
				isFlockBackend
					? page.waitForResponse(/suite\.meet\.api\.media\.enter/, { timeout: meetingReadyTimeout })
					: undefined,
				joinButton.click({ timeout: previewTimeout }),
			]);
			if ((await entered?.text())?.includes('"conflict"')) {
				await page.getByRole("button", { name: "Switch here" }).click();
			}
			await waitForMeetingReady(page);
			return;
		} catch (error) {
			const previewStillVisible = await preview.isVisible().catch(() => false);
			const layoutVisible = await meetingLayout.isVisible().catch(() => false);
			if (previewStillVisible && !layoutVisible) {
				throw error;
			}
		}
	}

	await waitForMeetingReady(page);
}

async function joinHostAndGuest(
	hostPage: Page,
	guest: Participant,
	meetingId: string,
	guestName: string,
): Promise<void> {
	await Promise.all([
		(async () => {
			await gotoAppPage(hostPage, `/meet/${meetingId}`);
			await joinFromPreview(hostPage);
		})(),
		guest.joinAsGuest(meetingId, guestName),
	]);
}

async function createMeetingViaUi(
	page: Page,
	meetingType: MeetingType = "open",
): Promise<string> {
	await page.getByRole("button", { name: "Instant meet" }).waitFor({
		state: "visible",
		timeout: 20_000,
	});

	if (meetingType === "open") {
		await page.getByRole("button", { name: "Instant meet" }).click();
	} else {
		await page.getByRole("button", { name: "Restricted meet" }).click();
	}

	await page.waitForURL(/\/meet\/[a-z0-9-]+$/);

	const url = new URL(page.url());
	const match = url.pathname.match(/\/meet\/([a-z0-9-]+)$/);
	if (!match) {
		throw new Error(`Could not extract meeting id from URL: ${page.url()}`);
	}

	return match[1];
}

async function buildParticipant(browser: Browser): Promise<Participant> {
	const context = await browser.newContext();
	await prepareContext(context);
	const page = await context.newPage();

	return {
		context,
		page,
		async joinAsGuest(meetingId: string, guestName: string) {
			await gotoAppPage(page, `/meet/${meetingId}`);
			await expect(page.getByRole("heading", { name: "Ready to join?" })).toBeVisible({
				timeout: previewTimeout,
			});
			const guestNameInput = page.getByPlaceholder("John Doe");
			await guestNameInput.fill(guestName);
			await expect(guestNameInput).toHaveValue(guestName);
			await expect(page.getByRole("button", { name: "Join meeting" })).toBeEnabled({
				timeout: previewTimeout,
			});
			await joinFromPreview(page);
		},
		async joinAsHost(meetingId: string) {
			await loginViaApi(context.request, meetHost);
			await gotoAppPage(page, "/meet/");
			await gotoAppPage(page, `/meet/${meetingId}`);
			await joinFromPreview(page);
		},
	};
}

const cpuSeconds = () => Number(readFileSync("/sys/fs/cgroup/cpu.stat", "utf8").match(/usage_usec (\d+)/)![1]) / 1e6;

export const test = base.extend<TestFixtures & { cpu: void }>({
	cpu: [async ({}, use, info) => {
		const before = cpuSeconds();
		const started = Date.now();
		await use();
		console.log(`COST ${(cpuSeconds() - before).toFixed(1)}cpu ${((Date.now() - started) / 1000).toFixed(1)}s ${info.project.name} ${info.title.slice(0, 80)}`);
	}, { auto: true }],
	hostPage: async ({ browser }, use) => {
		const context = await browser.newContext();
		await prepareContext(context);
		await loginViaApi(context.request, meetHost);
		const page = await context.newPage();
		await gotoAppPage(page, "/meet/");
		await use(page);
		await context.unrouteAll({ behavior: "ignoreErrors" });
		await context.close();
	},

	createMeeting: async ({ playwright }, use) => {
		const api = await playwright.request.newContext({ baseURL });
		await loginViaApi(api, meetHost);

		await use(async (meetingType = "open") => {
			await clearMeetingRateLimits(api);
			return createMeetingViaApi(api, meetingType);
		});

		await api.dispose();
	},

	createMeetingViaUi: async ({ hostPage }, use) => {
		await use(async (meetingType = "open") => {
			await clearMeetingRateLimits(hostPage.request);
			return createMeetingViaUi(hostPage, meetingType);
		});
	},

	createParticipant: async ({ browser }, use) => {
		const participants: Participant[] = [];

		await use(async () => {
			const participant = await buildParticipant(browser);
			participants.push(participant);
			return participant;
		});

		await Promise.all(
			participants.map(async ({ context }) => {
				await context.unrouteAll({ behavior: "ignoreErrors" });
				await context.close();
			}),
		);
	},
});

export { expect, joinFromPreview, joinHostAndGuest };
export { appUrl };
export type { Participant };
