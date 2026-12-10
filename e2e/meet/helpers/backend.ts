import type { APIRequestContext } from "@playwright/test";

export type MeetBackend = "sfu" | "flock";

export function getMeetBackend(): MeetBackend {
	const raw = (process.env.MEET_E2E_BACKEND ?? "sfu").trim().toLowerCase();
	if (raw === "sfu" || raw === "flock") return raw;
	throw new Error(`Unsupported MEET_E2E_BACKEND: ${raw} (expected "sfu" or "flock")`);
}

export const isFlockBackend = getMeetBackend() === "flock";

export async function setMeetBackend(
	request: APIRequestContext,
	backend: MeetBackend,
): Promise<void> {
	const response = await request.post(
		"/api/v2/method/suite.meet.api.test_helpers.set_media_backend",
		{ data: { backend } },
	);
	if (!response.ok()) {
		throw new Error(
			`Failed to set Meet E2E backend to ${backend} (${response.status()}): ${await response.text()}`,
		);
	}
}
