import { test, expect, joinFromPreview, appUrl } from "../fixtures/test";
import { meetHostName } from "../helpers/auth";
import { expectRemoteVideoReceiving } from "../helpers/media";

test.describe("Multi participant", () => {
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
