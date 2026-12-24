import type { APIRequestContext } from "@playwright/test";
import { io } from "socket.io-client";

import { loginViaApi } from "../../shared/auth";
import { expect, test } from "../fixtures/test";

const RECONNECTED_MS = 20_000;
const socketioPort = process.env.E2E_SOCKETIO_PORT ?? "9000";

async function connect(api: APIRequestContext, baseURL: string) {
	const { cookies } = await api.storageState();
	const sid = cookies.find((cookie) => cookie.name === "sid")?.value ?? "";
	const site = new URL(baseURL);
	const socket = io(`http://${site.hostname}:${socketioPort}/${site.hostname}`, {
		extraHeaders: { Cookie: `sid=${sid}`, Origin: site.origin },
		forceNew: true,
		transports: ["websocket"],
	});
	const seen = { connections: 0, privateEvents: 0 };
	socket.on("connect", () => (seen.connections += 1));
	socket.on("suite_session_ended", () => (seen.privateEvents += 1));
	await expect.poll(() => seen.connections).toBe(1);
	return { socket, seen };
}

test("a session that ended gets no more of the user's live events, and their other sessions do", async ({
	baseURL,
	owner,
	playwright,
}) => {
	if (!baseURL) throw new Error("Playwright baseURL is required");
	const sessions = await Promise.all([1, 2, 3].map(() => playwright.request.newContext({ baseURL })));
	for (const session of sessions) await loginViaApi(session, owner.user);
	const [ended, kept, another] = sessions;
	const endedClient = await connect(ended, baseURL);
	const keptClient = await connect(kept, baseURL);

	try {
		expect((await ended.post("/api/method/logout")).ok()).toBe(true);
		for (const { seen } of [endedClient, keptClient]) {
			await expect.poll(() => seen.connections, { timeout: RECONNECTED_MS }).toBe(2);
			expect(seen.privateEvents).toBe(1);
		}

		expect((await another.post("/api/method/logout")).ok()).toBe(true);
		await expect.poll(() => keptClient.seen.privateEvents).toBe(2);
		expect(endedClient.seen.privateEvents).toBe(1);
	} finally {
		endedClient.socket.disconnect();
		keptClient.socket.disconnect();
		await Promise.all(sessions.map((session) => session.dispose()));
	}
});
