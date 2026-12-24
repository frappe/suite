import { test, expect, joinFromPreview, joinHostAndGuest } from "../fixtures/test";

test.describe("Reactions and raise hand", () => {
	test("guest reaction and raised hand are visible to the host", async ({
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
			`Guest Engage ${test.info().parallelIndex}`,
		);

		await guest.page.getByRole("button", { name: "Reactions" }).click();
		await guest.page.getByLabel("Send 👍 reaction").click();

		await expect(hostPage.locator("[aria-label^='Reaction 👍']")).toBeVisible();

		await guest.page.getByRole("button", { name: "Reactions" }).click();
		await guest.page.getByRole("button", { name: "Raise hand" }).click();

		await expect(hostPage.locator("[aria-label*='has raised their hand']")).toBeVisible();
		await hostPage.getByRole("button", { name: "Show participants" }).click();
		await expect(
			hostPage.getByTestId("people-panel").getByLabel(/has raised their hand/),
		).toBeVisible();
	});
});

test("polls expose totals to guests and results to voters, including on rejoin", async ({
	hostPage,
	createMeeting,
	createParticipant,
}) => {
	const meetingId = await createMeeting();
	const guest = await createParticipant();
	const late = await createParticipant();
	const question = "Which session should we open?";

	await joinHostAndGuest(hostPage, guest, meetingId, "Poll Guest");
	await hostPage.getByRole("button", { name: "Show chat" }).click();
	const hostChat = hostPage.getByTestId("chat-panel");
	await hostChat.locator("[aria-haspopup='menu']").click();
	await hostPage.getByText("Create poll", { exact: true }).click();
	await hostPage.getByPlaceholder("Ask your audience something…").fill(question);
	await hostPage.getByPlaceholder("Option 1").fill("Morning");
	await hostPage.getByPlaceholder("Option 2").fill("Afternoon");
	await hostPage.getByRole("button", { name: "Create poll", exact: true }).click();

	await expect(guest.page.getByText(/started a poll/)).toBeVisible();
	await guest.page.getByRole("button", { name: "Show chat" }).click();
	const guestChat = guest.page.getByTestId("chat-panel");
	await expect(guestChat.getByRole("heading", { name: question })).toBeVisible();
	await expect(guestChat.getByRole("button", { name: "Morning", exact: true })).toBeDisabled();
	await expect(hostChat.getByRole("button", { name: "Close poll" })).toHaveCount(0);

	await hostChat.getByRole("button", { name: "Morning", exact: true }).click();
	await expect(hostChat.getByRole("button", { name: /Morning.*1 vote/ })).toBeDisabled();
	await expect(guestChat.getByText("1 vote", { exact: false })).toBeVisible();
	await expect(guestChat.getByRole("button", { name: "Morning", exact: true })).toBeDisabled();

	await late.joinAsGuest(meetingId, "Late Poll Guest");
	await late.page.getByRole("button", { name: "Show chat" }).click();
	await expect(late.page.getByTestId("chat-panel").getByRole("heading", { name: question })).toBeVisible();

	await hostPage.reload();
	await joinFromPreview(hostPage);
	await hostPage.getByRole("button", { name: "Show chat" }).click();
	await expect(hostChat.getByRole("button", { name: /Morning.*1 vote/ })).toBeDisabled();
});
