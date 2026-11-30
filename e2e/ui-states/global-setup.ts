import { resolve } from "node:path";
import { request, type FullConfig } from "@playwright/test";
import { provisionUsers, readRun } from "../drive-backed-apps/global-setup";
import { loginViaApi } from "../shared/auth";

export const STATE_DIR = resolve(__dirname, ".state");
const USER_COUNT = 4;

const NAMES = [
	["Priya", "Nair"],
	["Arjun", "Mehta"],
	["Sana", "Iqbal"],
	["Rohan", "Desai"],
] as const;

export default async function globalSetup(config: FullConfig): Promise<void> {
	await provisionUsers(config, STATE_DIR, USER_COUNT);
	const baseURL = config.projects[0]?.use.baseURL;
	if (typeof baseURL !== "string") throw new Error("Playwright baseURL is required");
	const admin = await request.newContext({ baseURL });
	await loginViaApi(admin);
	for (const [index, user] of readRun(STATE_DIR).users.entries()) {
		const [first_name, last_name] = NAMES[index % NAMES.length];
		const response = await admin.put(`/api/resource/User/${encodeURIComponent(user.email)}`, {
			data: { first_name, last_name },
		});
		if (!response.ok()) throw new Error(`Renaming ${user.email} failed: ${response.status()}`);
	}
	await admin.dispose();
}
