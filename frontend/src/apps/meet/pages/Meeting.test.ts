// @vitest-environment jsdom
import { createApp, nextTick } from "vue";
import { expect, it, vi } from "vitest";
import Meeting from "./Meeting.vue";

vi.mock("vue-router", () => ({
	useRoute: () => ({ params: { meetingId: "meeting-room" } }),
}));
vi.mock("./MeetSFUMeeting.vue", () => ({
	default: { template: "<div>Stock meeting preview</div>" },
}));

it("mounts the stock meeting without checking media routing on an unconfigured site", async () => {
	const request = vi.spyOn(window, "fetch").mockRejectedValue(new Error("offline"));
	const root = document.createElement("div");
	const app = createApp(Meeting);
	try {
		app.mount(root);
		await nextTick();
		expect(root.textContent).toContain("Stock meeting preview");
		expect(request).not.toHaveBeenCalled();
	} finally {
		app.unmount();
		request.mockRestore();
	}
});
