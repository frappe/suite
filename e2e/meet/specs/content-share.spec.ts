import type { Page } from "@playwright/test";

import { expect, joinHostAndGuest, test } from "../fixtures/test";

const STAGE = "[data-content-share]";

function editorOn(page: Page) {
	return page.locator(`${STAGE} [role="textbox"][aria-label="Document editor"]`);
}

async function shareNewDocument(page: Page) {
	await page.getByRole("toolbar", { name: "Meeting controls" }).hover();
	await page.getByRole("button", { name: "Present" }).click();
	await page.getByText("Share a document").first().click();
	const dialog = page.getByRole("dialog");
	await dialog.getByRole("radio", { name: "Can edit" }).click();
	await expect(dialog.getByText("Guests in the call can view but not edit.")).toBeVisible();
	await dialog.getByRole("button", { name: "Document", exact: true }).click();
}

test.describe("Content share", () => {
	test("a guest sees a shared document live, cannot edit it, and loses it when sharing stops", async ({
		hostPage,
		createMeeting,
		createParticipant,
	}) => {
		test.setTimeout(180_000);
		const meetingId = await createMeeting();
		const guest = await createParticipant();
		await joinHostAndGuest(hostPage, guest, meetingId, `Content Guest ${test.info().parallelIndex}`);

		const handedOut = guest.page.waitForResponse(
			async (response) =>
				response.url().includes("/content-shares/current") &&
				JSON.stringify(await response.json().catch(() => null)).includes('"token"'),
		);
		await shareNewDocument(hostPage);
		const { data: share } = await (await handedOut).json();
		expect(share.token).toEqual(expect.any(String));
		await expect(editorOn(hostPage)).toBeVisible({ timeout: 60_000 });
		await expect(guest.page.locator(STAGE)).toBeVisible({ timeout: 30_000 });
		await expect(editorOn(guest.page)).toBeVisible({ timeout: 60_000 });

		const line = `Shared into the call ${test.info().parallelIndex}`;
		await editorOn(hostPage).click();
		await hostPage.keyboard.type(line);
		await expect(editorOn(guest.page)).toContainText(line, { timeout: 30_000 });
		await expect(editorOn(guest.page)).toHaveAttribute("contenteditable", "false");

		const readWithLink = () =>
			guest.page.request.get(`/api/suite/drive/nodes/${share.node}`, {
				headers: { "X-Drive-Links": share.token },
			});
		expect((await readWithLink()).ok()).toBe(true);

		await hostPage.locator(STAGE).getByRole("button", { name: "Stop sharing" }).click();
		await expect(hostPage.locator(STAGE)).toHaveCount(0);
		await expect(guest.page.locator(STAGE)).toHaveCount(0, { timeout: 30_000 });
		expect((await readWithLink()).ok()).toBe(false);
	});
});
