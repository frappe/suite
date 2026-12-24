import { test, expect, joinFromPreview } from "../fixtures/test";
import { isFlockBackend } from "../helpers/backend";

test.describe("Joining and leaving", () => {
	test("host can join a new meeting and leave it", async ({
		hostPage,
		createMeetingViaUi,
	}) => {
		const meetingId = await createMeetingViaUi();

		await hostPage.goto(`/meet/${meetingId}`);
		await joinFromPreview(hostPage);

		await hostPage.getByRole("button", { name: "End call" }).click();
		await hostPage.getByRole("button", { name: "Leave meeting" }).click();

		await hostPage.waitForURL(/\/meet\/?$/);
		await expect(hostPage.getByRole("button", { name: "Instant meet" })).toBeVisible();
	});

	test("guest can join an open meeting from the preview", async ({
		createMeeting,
		createParticipant,
	}) => {
		const meetingId = await createMeeting();
		const guest = await createParticipant();

		await guest.joinAsGuest(meetingId, `Guest ${test.info().parallelIndex}`);

		await expect(guest.page.getByTestId("meeting-layout")).toBeVisible();
		await expect(guest.page.getByRole("button", { name: "End call" })).toBeVisible();
	});

	test("a guest who closes the page is no longer shown on the join page", async ({
		hostPage,
		createMeeting,
		createParticipant,
	}) => {
		test.skip(!isFlockBackend, "The old SFU reports presence itself");
		const meetingId = await createMeeting();
		const guest = await createParticipant();
		const guestName = `Closer ${test.info().parallelIndex}`;
		await guest.joinAsGuest(meetingId, guestName);

		const joinPage = async () => {
			const route = hostPage.waitForResponse(/suite\.meet\.api\.media\.route/);
			await hostPage.goto(`/meet/${meetingId}`);
			return (await route).text();
		};
		expect(await joinPage()).toContain(guestName);
		await guest.page.close();
		await expect.poll(joinPage, { timeout: 30_000 }).not.toContain(guestName);
	});
});
