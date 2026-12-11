import { appUrl, expect, joinHostAndGuest, test } from "../fixtures/test";
import { meetHostName } from "../helpers/auth";
import { isFlockBackend } from "../helpers/backend";
import { expectRemoteVideoReceiving } from "../helpers/media";

const disconnectTestEnabled =
	process.env.SFU_E2E_DISCONNECT_TEST === "true";
const disconnectWaitMs = Number.parseInt(
	process.env.SFU_E2E_DISCONNECT_WAIT_MS || "7000",
	10,
);

test("media fault fixture follows native network availability", async ({ createParticipant }) => {
	const participant = await createParticipant();
	const url = appUrl("/meet/network-availability-fixture");
	await participant.page.route(url, (route) =>
		route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Network availability</title>" }),
	);
	await participant.page.goto(url);
	await expect.poll(() => participant.page.evaluate(() => navigator.onLine)).toBe(true);
	try {
		await participant.context.setOffline(true);
		await expect.poll(() => participant.page.evaluate(() => navigator.onLine)).toBe(false);
	} finally {
		await participant.context.setOffline(false);
	}
	await expect.poll(() => participant.page.evaluate(() => navigator.onLine)).toBe(true);
});

test.describe("SFU reconnect", () => {
	test.skip(({ browserName }) => isFlockBackend || browserName === "firefox", "Tests legacy SFU socket disconnect recovery on Chromium");
	test.skip(
		!disconnectTestEnabled,
		"Requires the SFU E2E socket timeout configuration",
	);

	test("rejoins after the SFU removes an offline participant", async ({
		hostPage,
		createMeeting,
		createParticipant,
	}) => {
		test.setTimeout(120_000);
		const meetingId = await createMeeting();
		const guestName = "Guest Server Disconnect";
		const guest = await createParticipant();

		await joinHostAndGuest(hostPage, guest, meetingId, guestName);
		await Promise.all([
			expectRemoteVideoReceiving(hostPage, guestName),
			expectRemoteVideoReceiving(guest.page, meetHostName),
		]);

		await guest.context.setOffline(true);
		await expect(hostPage.locator("[data-participant-id]")).toHaveCount(1, {
			timeout: disconnectWaitMs + 10_000,
		});
		await guest.context.setOffline(false);

		await expect(hostPage.locator("[data-participant-id]")).toHaveCount(2, {
			timeout: 45_000,
		});
		await expect(guest.page.locator("[data-participant-id]")).toHaveCount(2, {
			timeout: 45_000,
		});
		await Promise.all([
			expectRemoteVideoReceiving(hostPage, guestName),
			expectRemoteVideoReceiving(guest.page, meetHostName),
		]);
	});
});
