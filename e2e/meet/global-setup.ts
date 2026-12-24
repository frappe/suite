import { request, type FullConfig } from "@playwright/test";
import { loginViaApi } from "../shared/auth";
import { provisionMeetHost } from "./helpers/auth";

async function waitForService(url: string, name: string): Promise<void> {
	for (let attempt = 0; attempt < 40; attempt += 1) {
		try {
			const response = await fetch(url, { method: "GET" });
			if (response.ok || response.status < 500) {
				return;
			}
		} catch {}

		await new Promise((resolve) => setTimeout(resolve, 1000));
	}

	throw new Error(`${name} did not become ready: ${url}`);
}

export default async function globalSetup(config: FullConfig): Promise<void> {
	const projectUse = config.projects[0]?.use ?? {};
	const baseURL = String(
		projectUse.baseURL ?? process.env.BASE_URL ?? "http://localhost:8098",
	);
	await waitForService(baseURL, "Frappe Meet");
	const flockBaseURL = process.env.FLOCK_URL ?? "http://127.0.0.1:7880";
	await waitForService(`${flockBaseURL.replace(/\/$/, "")}/health`, "Flock gateway");

	const api = await request.newContext({ baseURL });
	await loginViaApi(api);
	await provisionMeetHost(api);
	await api.dispose();
}
