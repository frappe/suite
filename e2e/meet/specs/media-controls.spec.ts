import { test, expect, joinHostAndGuest } from "../fixtures/test";
import { meetHostName } from "../helpers/auth";
import {
	expectRemoteVideoReceiving,
	expectVideoReceiving,
} from "../helpers/media";

test.describe("Media controls", () => {
	test("camera and microphone toggles are reflected remotely", async ({
		hostPage,
		createMeeting,
		createParticipant,
	}) => {
		const meetingId = await createMeeting();
		const guest = await createParticipant();

		await joinHostAndGuest(
			hostPage,
			guest,
			meetingId,
			`Guest Media ${test.info().parallelIndex}`,
		);
		await expectRemoteVideoReceiving(guest.page, meetHostName);

		await hostPage.getByRole("button", { name: /Toggle video/ }).click();
		await hostPage.getByRole("button", { name: /Toggle audio/ }).click();

		const hostTile = guest.page.locator("[data-testid^='participant-tile-']", {
			hasText: meetHostName,
		});
		await expect(hostTile).toBeVisible({ timeout: 45_000 });
		await expect(hostTile).toHaveAttribute("data-audio-enabled", "false", { timeout: 45_000 });
		await expect(hostTile).toHaveAttribute("data-video-enabled", "false", { timeout: 45_000 });
	});

	test("screen sharing creates a dedicated remote tile", async ({
		hostPage,
		createMeeting,
		createParticipant,
	}) => {
		const meetingId = await createMeeting();
		const guest = await createParticipant();

		await joinHostAndGuest(
			hostPage,
			guest,
			meetingId,
			`Guest Screen ${test.info().parallelIndex}`,
		);

		await hostPage.getByRole("button", { name: "Toggle screen share" }).click();

		await expect(guest.page.locator("[data-tile-id^='screenshare-']")).toHaveCount(1);
		await expect(guest.page.getByText(`${meetHostName}'s screen`)).toBeVisible();
		await expectVideoReceiving(
			guest.page.locator("[data-tile-id^='screenshare-'] video").first(),
		);

		await hostPage.getByRole("button", { name: "Toggle screen share" }).click();

		await expect(guest.page.locator("[data-tile-id^='screenshare-']")).toHaveCount(0);
		await expect(guest.page.getByText(`${meetHostName}'s screen`)).toHaveCount(0);
	});
});
