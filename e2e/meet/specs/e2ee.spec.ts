import type { Page } from "@playwright/test";

import { appUrl, expect, joinFromPreview, joinHostAndGuest, test as base } from "../fixtures/test";
import { meetHostName } from "../helpers/auth";
import { isFlockBackend } from "../helpers/backend";
import { expectRemoteVideoReceiving, expectVideoReceiving } from "../helpers/media";
import { clearMeetingRateLimits, createMeetingViaApi } from "../helpers/meeting";
import { startScreenShare, stopScreenShare } from "../helpers/screenShare";

const test = base.extend({
	createMeeting: async ({ createMeeting, hostPage }, use) => {
		await use(async (meetingType) => {
			const meetingId = await createMeeting(meetingType);
			if (isFlockBackend) {
				const response = await hostPage.request.post(
					`/api/v2/document/Meet Room/${meetingId}/method/enable_e2ee`,
				);
				expect(response.ok()).toBe(true);
			}
			return meetingId;
		});
	},
});

async function expectParticipantsAndVideo(hostPage: Page, guestPage: Page, guestName: string): Promise<void> {
	await Promise.all([
		expect(hostPage.locator("[data-participant-id]:not(audio)")).toHaveCount(2, {
			timeout: 30_000,
		}),
		expect(guestPage.locator("[data-participant-id]:not(audio)")).toHaveCount(2, {
			timeout: 30_000,
		}),
	]);
	await Promise.all([
		expectRemoteVideoReceiving(guestPage, meetHostName),
		expectRemoteVideoReceiving(hostPage, guestName),
	]);
}

async function openMeetingAccessSettings(page: Page): Promise<void> {
	await page.getByRole("button", { name: "More options" }).click();
	await page.getByRole("menuitem", { name: "Settings" }).click();
	await page.getByRole("tab", { name: "Controls" }).click();
}

async function enableE2EEInSettings(page: Page): Promise<void> {
	if (isFlockBackend) return;
	await openMeetingAccessSettings(page);
	const toggle = page.getByRole("switch", { name: "End-to-end encryption" });
	await expect(toggle).toBeVisible();
	if (!(await toggle.isChecked())) {
		await toggle.click();
		await expect(toggle).toBeChecked({ timeout: 15_000 });
		await expect(page.getByText("Encryption fingerprint")).toBeVisible({
			timeout: 30_000,
		});
	}
	await closeSettings(page);
}

async function closeSettings(page: Page): Promise<void> {
	const settingsDialog = page.getByRole("dialog", { name: "Settings" });
	await expect(async () => {
		if (await settingsDialog.isVisible()) {
			await page.keyboard.press("Escape");
		}
		await expect(settingsDialog).not.toBeVisible({ timeout: 1_000 });
	}).toPass({ timeout: 10_000 });
}

async function openMeetingInformation(page: Page): Promise<void> {
	await page.getByRole("button", { name: /Meeting information/ }).click();
}

async function readFingerprint(page: Page): Promise<string> {
	await openMeetingInformation(page);
	const section = page
		.getByText("Encryption fingerprint", { exact: true })
		.locator("xpath=..");
	await expect(section).toBeVisible({ timeout: 30_000 });
	const value = section.locator("[title]").first();
	await expect(value).toHaveAttribute("title", /\S/);
	return ((await value.getAttribute("title")) ?? "").trim();
}

async function expectScreenShareReceiving(page: Page): Promise<void> {
	const tile = page.locator("[data-tile-id^='screenshare-']");
	await expect(tile).toHaveCount(1, { timeout: 45_000 });
	await expect(page.getByText(`${meetHostName}'s screen`)).toBeVisible();
	await expectVideoReceiving(tile.locator("video").first());
}

async function forceSFUReconnect(page: Page): Promise<void> {
	await page.context().setOffline(true);
	await page.waitForTimeout(1500);
	await page.context().setOffline(false);
}

function capturePageErrors(page: Page, filterPatterns: string[] = []) {
	const errors: string[] = [];
	const onPageError = (error: Error) => errors.push(error.stack ?? error.message);
	const onConsole = (message: { type(): string; text(): string }) => {
		const text = message.text();
		if (message.type() !== "error") return;
		if (filterPatterns.some((p) => text.includes(p))) return;
		errors.push(text);
	};
	page.on("pageerror", onPageError);
	page.on("console", onConsole);
	return {
		assertNoErrors() {
			page.off("pageerror", onPageError);
			page.off("console", onConsole);
			expect(errors).toEqual([]);
		},
	};
}

test.describe("E2EE", () => {
	test.skip(
		({ browserName }) => browserName === "firefox" && !isFlockBackend,
		"E2EE on the legacy SFU runs in Chromium",
	);
	test("turning on encryption restarts a running call for everyone", async ({
		hostPage,
		createParticipant,
	}) => {
		test.skip(!isFlockBackend, "The old SFU encrypts a running call in place");
		await clearMeetingRateLimits(hostPage.request);
		const meetingId = await createMeetingViaApi(hostPage.request);
		const guest = await createParticipant();
		await joinHostAndGuest(hostPage, guest, meetingId, "Guest Restart");
		await expectParticipantsAndVideo(hostPage, guest.page, "Guest Restart");
		const guestTile = hostPage.locator("[data-testid^='participant-tile-']", { hasText: "Guest Restart" });
		await guest.page.getByRole("button", { name: /Toggle audio/ }).click();
		await expect(guestTile).toHaveAttribute("data-audio-enabled", "false");

		await openMeetingAccessSettings(hostPage);
		const toggle = hostPage.getByRole("switch", { name: "End-to-end encryption" });
		await toggle.click();
		await hostPage.getByRole("button", { name: "Restart call" }).click();
		await expect(toggle).toBeChecked();
		await closeSettings(hostPage);

		await expectParticipantsAndVideo(hostPage, guest.page, "Guest Restart");
		await expect(guestTile).toHaveAttribute("data-audio-enabled", "false");
		const fingerprint = await readFingerprint(hostPage);
		expect(await readFingerprint(guest.page)).toBe(fingerprint);
	});

	test("participants keep video after E2EE is enabled", async ({ hostPage, createMeeting, createParticipant }) => {
		const meetingId = await createMeeting();
		const guestName = "Guest E2EE";
		const guest = await createParticipant();

		await joinHostAndGuest(hostPage, guest, meetingId, guestName);
		await expectParticipantsAndVideo(hostPage, guest.page, guestName);

		const hostErrors = capturePageErrors(hostPage);
		await enableE2EEInSettings(hostPage);

		await expectParticipantsAndVideo(hostPage, guest.page, guestName);
		hostErrors.assertNoErrors();
	});

	test("Flock carries only encrypted media and Suite only encrypted chat", async ({
		hostPage,
		createMeeting,
		createParticipant,
	}) => {
		test.skip(!isFlockBackend, "The Flock call page attaches its own transforms");
		const meetingId = await createMeeting();
		const [reader, bystander] = [await createParticipant(), await createParticipant()];
		await bystander.page.addInitScript(() => {
			Object.defineProperty(RTCRtpReceiver.prototype, "transform", { set() {} });
		});
		await joinHostAndGuest(hostPage, reader, meetingId, "Reader");
		await bystander.joinAsGuest(meetingId, "Bystander");
		await Promise.all([
			expectRemoteVideoReceiving(reader.page, meetHostName),
			expectRemoteVideoReceiving(reader.page, "Bystander"),
		]);
		const undecrypted = bystander.page
			.locator("[data-testid^='participant-tile-']", { hasText: meetHostName })
			.locator("video")
			.first();
		await expect(undecrypted).toBeAttached();
		expect(await undecrypted.evaluate((video: HTMLVideoElement) => video.currentTime)).toBe(0);

		const sent = hostPage.waitForRequest(/suite\.meet\.api\.chat\.send$/);
		await hostPage.getByRole("button", { name: "Show chat" }).click();
		await hostPage.getByPlaceholder("Type a message").fill("quarterly numbers");
		await hostPage.getByRole("button", { name: "Send message" }).click();
		expect((await sent).postDataJSON().message).toMatch(/^e2ee:\d+:/);
		await reader.page.getByRole("button", { name: "Show chat" }).click();
		await expect(
			reader.page.getByTestId("chat-panel").getByText("quarterly numbers", { exact: true }),
		).toBeVisible();
	});

	test.describe("heavy coverage", () => {
		test.describe.configure({ timeout: 90_000 });

		test(
			"a participant can rejoin an E2EE meeting after leaving",
			{ tag: "@meet-group-2" },
			async ({ hostPage, createMeeting, createParticipant }) => {
				const meetingId = await createMeeting();
				const guestName = "Guest Rejoin E2EE";
				const guest = await createParticipant();

				await joinHostAndGuest(hostPage, guest, meetingId, guestName);

				await Promise.all([
					expectRemoteVideoReceiving(guest.page, meetHostName),
					expectRemoteVideoReceiving(hostPage, guestName),
				]);

				await enableE2EEInSettings(hostPage);

				await Promise.all([
					expectRemoteVideoReceiving(guest.page, meetHostName),
					expectRemoteVideoReceiving(hostPage, guestName),
				]);

				await guest.page.goto(appUrl("/meet/"));
				await clearMeetingRateLimits(hostPage.request);
				await expect(hostPage.locator("[data-participant-id]:not(audio)")).toHaveCount(1, {
					timeout: 30_000,
				});

				const hostErrors = capturePageErrors(hostPage);
				const guestErrors = capturePageErrors(guest.page, ["refresh_sfu_token", "403 (FORBIDDEN)"]);
				await guest.joinAsGuest(meetingId, guestName);

				await expect(hostPage.locator("[data-participant-id]:not(audio)")).toHaveCount(2, {
					timeout: 30_000,
				});
				await expect(guest.page.locator("[data-participant-id]:not(audio)")).toHaveCount(2, {
					timeout: 30_000,
				});
				await Promise.all([
					expectRemoteVideoReceiving(guest.page, meetHostName),
					expectRemoteVideoReceiving(hostPage, guestName),
				]);
				hostErrors.assertNoErrors();
				guestErrors.assertNoErrors();
			},
		);

		test(
			"the host can leave and rejoin an E2EE meeting while a guest stays",
			{ tag: "@meet-group-2" },
			async ({ hostPage, createMeeting, createParticipant }) => {
				const meetingId = await createMeeting();
				const guestName = "Guest Host Rejoin E2EE";
				const guest = await createParticipant();

				await joinHostAndGuest(hostPage, guest, meetingId, guestName);

				await Promise.all([
					expectRemoteVideoReceiving(guest.page, meetHostName),
					expectRemoteVideoReceiving(hostPage, guestName),
				]);

				await enableE2EEInSettings(hostPage);

				await Promise.all([
					expectRemoteVideoReceiving(guest.page, meetHostName),
					expectRemoteVideoReceiving(hostPage, guestName),
				]);

				await hostPage.goto(appUrl("/meet/"));
				await clearMeetingRateLimits(hostPage.request);

				await expect(guest.page.locator("[data-participant-id]:not(audio)")).toHaveCount(1, {
					timeout: 30_000,
				});
				await expect(guest.page.getByRole("toolbar", { name: "Meeting controls" })).toBeVisible();

				const teardownErrors = ["request_consumer_keyframe", "refresh_sfu_token", "403 (FORBIDDEN)"];
				const hostErrors = capturePageErrors(hostPage, teardownErrors);
				const guestErrors = capturePageErrors(guest.page, teardownErrors);

				await hostPage.goto(appUrl(`/meet/${meetingId}`));
				await joinFromPreview(hostPage);

				await expect(hostPage.locator("[data-participant-id]:not(audio)")).toHaveCount(2, {
					timeout: 45_000,
				});
				await expect(guest.page.locator("[data-participant-id]:not(audio)")).toHaveCount(2, {
					timeout: 45_000,
				});

				await Promise.all([
					expectRemoteVideoReceiving(guest.page, meetHostName),
					expectRemoteVideoReceiving(hostPage, guestName),
				]);
				hostErrors.assertNoErrors();
				guestErrors.assertNoErrors();
			},
		);

		test(
			"screen share streams stay healthy in an E2EE meeting",
			{ tag: "@meet-group-1" },
			async ({ hostPage, createMeeting, createParticipant }) => {
				const meetingId = await createMeeting();
				const guestName = "Guest Screen E2EE";
				const guest = await createParticipant();

				await joinHostAndGuest(hostPage, guest, meetingId, guestName);

				await Promise.all([
					expectRemoteVideoReceiving(guest.page, meetHostName),
					expectRemoteVideoReceiving(hostPage, guestName),
				]);

				await enableE2EEInSettings(hostPage);

				const hostErrors = capturePageErrors(hostPage, ["request_consumer_keyframe"]);
				const guestErrors = capturePageErrors(guest.page, ["request_consumer_keyframe"]);
				await startScreenShare(hostPage);

				await expectScreenShareReceiving(guest.page);
				await stopScreenShare(hostPage);
				await expect(guest.page.locator("[data-tile-id^='screenshare-']")).toHaveCount(0);
				hostErrors.assertNoErrors();
				guestErrors.assertNoErrors();
			},
		);

		test(
			"multiple participants can join an active E2EE meeting and see the same fingerprint",
			{ tag: "@meet-group-1" },
			async ({ hostPage, createMeeting, createParticipant }) => {
				test.setTimeout(180_000);
				const meetingId = await createMeeting();
				const guestAName = "Guest Fingerprint A";
				const guestBName = "Guest Fingerprint B";
				const guestCName = "Guest Fingerprint C";
				const guestA = await createParticipant();
				const guestB = await createParticipant();
				const guestC = await createParticipant();

				await joinHostAndGuest(hostPage, guestA, meetingId, guestAName);

				await Promise.all([
					expectRemoteVideoReceiving(guestA.page, meetHostName),
					expectRemoteVideoReceiving(hostPage, guestAName),
				]);

				await enableE2EEInSettings(hostPage);

				await Promise.all([
					expectRemoteVideoReceiving(guestA.page, meetHostName),
					expectRemoteVideoReceiving(hostPage, guestAName),
				]);

				await guestB.joinAsGuest(meetingId, guestBName);
				await guestC.joinAsGuest(meetingId, guestCName);

				await Promise.all([
					expect(hostPage.locator("[data-participant-id]:not(audio)")).toHaveCount(4, {
						timeout: 45_000,
					}),
					expect(guestA.page.locator("[data-participant-id]:not(audio)")).toHaveCount(4, {
						timeout: 45_000,
					}),
					expect(guestB.page.locator("[data-participant-id]:not(audio)")).toHaveCount(4, {
						timeout: 45_000,
					}),
					expect(guestC.page.locator("[data-participant-id]:not(audio)")).toHaveCount(4, {
						timeout: 45_000,
					}),
				]);

				await Promise.all([
					expectRemoteVideoReceiving(hostPage, guestAName),
					expectRemoteVideoReceiving(hostPage, guestBName),
					expectRemoteVideoReceiving(hostPage, guestCName),
					expectRemoteVideoReceiving(guestA.page, meetHostName),
					expectRemoteVideoReceiving(guestB.page, meetHostName),
					expectRemoteVideoReceiving(guestC.page, meetHostName),
				]);

				const [guestAFingerprint, guestBFingerprint, guestCFingerprint] = await Promise.all([
					readFingerprint(guestA.page),
					readFingerprint(guestB.page),
					readFingerprint(guestC.page),
				]);
				expect(guestBFingerprint).toBe(guestAFingerprint);
				expect(guestCFingerprint).toBe(guestAFingerprint);
			},
		);
	});

	test("participants recover advancing streams after an SFU reconnect in an E2EE meeting", async ({
		hostPage,
		createMeeting,
		createParticipant,
	}) => {
		test.setTimeout(90_000);
		const meetingId = await createMeeting();
		const guestName = "Guest Reconnect E2EE";
		const guest = await createParticipant();

		await joinHostAndGuest(hostPage, guest, meetingId, guestName);
		await expectParticipantsAndVideo(hostPage, guest.page, guestName);
		await enableE2EEInSettings(hostPage);
		await expectParticipantsAndVideo(hostPage, guest.page, guestName);

		const guestErrors = capturePageErrors(guest.page, [
			"refresh_sfu_token",
			"403 (FORBIDDEN)",
			"request_consumer_keyframe",
			"ERR_INTERNET_DISCONNECTED",
			"Firefox can’t establish a connection to the server",
			"Failed to load MediaPipe Selfie Segmentation model",
			"Background effects processing error",
		]);
		const hostErrors = capturePageErrors(hostPage, ["request_consumer_keyframe"]);
		await forceSFUReconnect(guest.page);

		await expectParticipantsAndVideo(hostPage, guest.page, guestName);
		hostErrors.assertNoErrors();
		guestErrors.assertNoErrors();
	});
});
