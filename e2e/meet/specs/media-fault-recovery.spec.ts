import { appUrl, joinFromPreview, test } from "../fixtures/test";
import {
	expectLocalTrackReplaced,
	monitorRemoteVideoContinuity,
	stopLatestLocalTrack,
} from "../helpers/faults";
import { expectRemoteVideoReceiving } from "../helpers/media";

test.describe("Media fault recovery", () => {
	test.skip(({ browserName }) => browserName === "firefox", "Synthetic media fault injection runs on Chromium");
	test(
		"recovers an ended camera while healthy media keeps advancing",
		async ({ hostPage, createMeeting, createParticipant }) => {
			const meetingId = await createMeeting();
			const target = await createParticipant();
			const control = await createParticipant();
			await Promise.all([
				(async () => {
					await hostPage.goto(appUrl(`/meet/${meetingId}`));
					await joinFromPreview(hostPage);
				})(),
				target.joinAsGuest(meetingId, "Fault Target"),
				control.joinAsGuest(meetingId, "Healthy Control"),
			]);
			await Promise.all([
				expectRemoteVideoReceiving(hostPage, "Fault Target"),
				expectRemoteVideoReceiving(hostPage, "Healthy Control"),
			]);
			const controlMonitor = monitorRemoteVideoContinuity(
				hostPage,
				"Healthy Control",
			);
			const stoppedTrackId = await stopLatestLocalTrack(target.page, "video");
			try {
				await expectLocalTrackReplaced(target.page, "video", stoppedTrackId);
				await expectRemoteVideoReceiving(hostPage, "Fault Target");
			} finally {
				await controlMonitor.stop();
			}
		},
	);
});
