export type MeetBackend = "sfu" | "flock";

export function getMeetBackend(): MeetBackend {
	const raw = (process.env.MEET_E2E_BACKEND ?? "sfu").trim().toLowerCase();
	if (raw === "sfu" || raw === "flock") return raw;
	throw new Error(`Unsupported MEET_E2E_BACKEND: ${raw} (expected "sfu" or "flock")`);
}

export const isFlockBackend = getMeetBackend() === "flock";
