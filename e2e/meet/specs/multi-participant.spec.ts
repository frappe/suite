import { test, expect, joinFromPreview, appUrl } from "../fixtures/test";
import { meetHost, meetHostName } from "../helpers/auth";
import { loginViaApi } from "../../shared/auth";
import { isFlockBackend } from "../helpers/backend";
import { expectRemoteVideoReceiving } from "../helpers/media";

declare global {
	interface Window {
		__meetCaptureGate?: { waiting: boolean; release: (allow: boolean) => void };
	}
}

test.describe("Multi participant", () => {
	test("guest can join after a transient preview access-check failure", async ({
		createMeeting, createParticipant,
	}) => {
		test.skip(isFlockBackend, "Tests legacy SFU preview access-check retry");
		const meetingId = await createMeeting();
		const guest = await createParticipant();
		let accessChecks = 0;
		await guest.page.route("**/api/suite/meet/rooms/access**", async (route) => {
			accessChecks++;
			if (accessChecks === 1) {
				await route.fulfill({ status: 503, contentType: "application/json", body: "{}" });
				return;
			}
			await route.continue();
		});
		await guest.joinAsGuest(meetingId, "Access Retry");
		expect(accessChecks).toBeGreaterThan(1);
		await expect(guest.page.getByTestId("meeting-layout")).toBeVisible();
	});

	test("loopback SFU override preserves a non-default HTTPS port", async ({
		createMeeting, createParticipant,
	}) => {
		test.skip(isFlockBackend, "Tests legacy SFU preview URL override");
		const meetingId = await createMeeting();
		const previousEndpoint = process.env.MEET_TEST_SFU_URL;
		let guest;
		try {
			process.env.MEET_TEST_SFU_URL = "https://127.0.0.1:4444";
			guest = await createParticipant();
		} finally {
			if (previousEndpoint === undefined) delete process.env.MEET_TEST_SFU_URL;
			else process.env.MEET_TEST_SFU_URL = previousEndpoint;
		}
		await loginViaApi(guest.context.request, meetHost);
		await guest.page.goto(appUrl("/meet/"));
		const response = await guest.page.evaluate(async (id) => {
			const result = await fetch(`/api/v2/method/suite.meet.api.meeting.get_sfu_presence_preview_token?meeting_id=${encodeURIComponent(id)}`);
			return { status: result.status, body: await result.json() };
		}, meetingId);
		expect(response.status).toBe(200);
		expect(response.body.data.sfu_url).toBe("https://127.0.0.1:4444");
		expect(response.body.data.sfu_port).toBe(4444);
		expect(response.body.data.auth_token).toEqual(expect.any(String));
	});

	for (const allowCapture of [true, false]) {
		test(`waits for initial capture before guest join (${allowCapture ? "allowed" : "denied"})`, async ({
			hostPage, createMeeting, createParticipant,
		}) => {
			test.skip(isFlockBackend, "Tests legacy SFU preview capture gate");
			const meetingId = await createMeeting();
			const control = await createParticipant();
			await Promise.all([
				(async () => {
					await hostPage.goto(appUrl(`/meet/${meetingId}`));
					await joinFromPreview(hostPage);
				})(),
				control.joinAsGuest(meetingId, "Capture Control"),
			]);
			const delayed = await createParticipant();
			await delayed.context.addInitScript(() => {
				const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
				let release!: (allow: boolean) => void;
				const gate = new Promise<boolean>((resolve) => { release = resolve; });
				window.__meetCaptureGate = { waiting: false, release };
				navigator.mediaDevices.getUserMedia = async (constraints) => {
					window.__meetCaptureGate!.waiting = true;
					if (!(await gate)) throw new DOMException("Test capture denied", "NotAllowedError");
					return original(constraints);
				};
			});
			await delayed.page.goto(appUrl(`/meet/${meetingId}`));
			await delayed.page.getByPlaceholder("John Doe").fill("Delayed Capture");
			await delayed.page.waitForFunction(() => window.__meetCaptureGate?.waiting === true);
			try {
				await expect(delayed.page.getByRole("button", { name: /Join meeting$/ })).toBeDisabled();
			} finally {
				await delayed.page.evaluate((allow) => window.__meetCaptureGate!.release(allow), allowCapture);
			}
			await joinFromPreview(delayed.page);
			await expect(delayed.page.getByTestId("meeting-layout")).toBeVisible();
			await expect(hostPage.locator("[data-testid^='participant-tile-']")).toHaveCount(3);
			await expectRemoteVideoReceiving(delayed.page, meetHostName);
			await expectRemoteVideoReceiving(delayed.page, "Capture Control");
			if (allowCapture) {
				await expectRemoteVideoReceiving(hostPage, "Delayed Capture");
			} else {
				const tile = hostPage.locator("[data-testid^='participant-tile-']", { hasText: "Delayed Capture" });
				await expect(tile).toHaveAttribute("data-video-enabled", "false");
				await expect(tile).toHaveAttribute("data-audio-enabled", "false");
			}
		});
	}

	test("host and two guests see the same meeting", async ({
		hostPage,
		createMeeting,
		createParticipant,
	}) => {
		const meetingId = await createMeeting();
		const guestOne = await createParticipant();
		const guestTwo = await createParticipant();
		const guestOneName = `Guest One ${test.info().parallelIndex}`;
		const guestTwoName = `Guest Two ${test.info().parallelIndex}`;

		await hostPage.goto(appUrl(`/meet/${meetingId}`));
		await joinFromPreview(hostPage);
		await hostPage.getByRole("button", { name: "Show participants" }).click();

		const peoplePanel = hostPage.getByTestId("people-panel");
		const peopleHeading = (count: number) =>
			peoplePanel.getByRole("heading", { name: `People ${count} in call`, exact: true });
		await expect(peopleHeading(1)).toBeVisible();

		await guestOne.joinAsGuest(meetingId, guestOneName);
		await expect(peopleHeading(2)).toBeVisible();

		await guestTwo.joinAsGuest(meetingId, guestTwoName);
		await expect(peopleHeading(3)).toBeVisible();

		await expect(hostPage.locator("[data-testid^='participant-tile-']")).toHaveCount(3);
		await Promise.all([
			expectRemoteVideoReceiving(hostPage, "Guest One"),
			expectRemoteVideoReceiving(hostPage, "Guest Two"),
			expectRemoteVideoReceiving(guestOne.page, meetHostName),
			expectRemoteVideoReceiving(guestTwo.page, meetHostName),
		]);
		await expect(peoplePanel).toContainText(meetHostName);
		await expect(peoplePanel).toContainText("Guest One");
		await expect(peoplePanel).toContainText("Guest Two");

		await guestTwo.page.getByRole("button", { name: "End call" }).click();
		await guestTwo.page.getByRole("button", { name: "Leave meeting" }).click();
		await expect(peopleHeading(2)).toBeVisible();
	});
});
