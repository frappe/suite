export type MediaRoute = { backend: "meet" } | AlternateMediaRoute;

export interface AlternateMediaRoute {
	backend: "alternate";
	call: string | null;
	sdk_url: string;
	end_to_end_encrypted: false;
	e2ee_pending: boolean;
	transport: "direct-or-relay" | "relay-udp" | "relay-tcp";
}

export async function loadMeetingMediaRoute(
	meetingId: string,
	signal: AbortSignal,
): Promise<MediaRoute> {
	const params = new URLSearchParams({ meeting_id: meetingId });
	const response = await fetch(`/api/v2/method/suite.meet.api.media.route?${params}`, { signal });
	if (!response.ok) throw new Error("Could not load the meeting media service.");
	const { data } = await response.json();
	if (data?.backend === "meet") return { backend: "meet" };
	if (data?.backend === "alternate" &&
		typeof data.sdk_url === "string" &&
		data.end_to_end_encrypted === false &&
		typeof data.e2ee_pending === "boolean" &&
		["direct-or-relay", "relay-udp", "relay-tcp"].includes(data.transport) &&
		(data.call === null || typeof data.call === "string")) {
		return data;
	}
	throw new Error("The meeting media service returned an invalid route.");
}
