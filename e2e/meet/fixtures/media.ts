export const STUB_MEDIA_SCRIPT = `(() => {
	window.localStorage.setItem("mediaPref.autoHideToolbar", "0");

	if (navigator.permissions?.query) {
		const originalQuery = navigator.permissions.query.bind(navigator.permissions);
		navigator.permissions.query = async (descriptor) =>
			descriptor?.name === "camera" || descriptor?.name === "microphone"
				? { name: descriptor.name, state: "granted", onchange: null, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }
				: originalQuery(descriptor);
	}

	if (!navigator.mediaDevices) {
		Object.defineProperty(navigator, "mediaDevices", {
			value: {},
			configurable: true,
		});
	}

	navigator.mediaDevices.getDisplayMedia = async () => {
		const canvas = document.createElement("canvas");
		canvas.width = 640;
		canvas.height = 360;
		const context = canvas.getContext("2d");
		let tick = 0;
		const draw = () => {
			if (!context) return;
			context.fillStyle = "#111827";
			context.fillRect(0, 0, canvas.width, canvas.height);
			context.fillStyle = "#f9fafb";
			context.font = "24px sans-serif";
			context.fillText("screen", 24, 48);
			context.fillText(String(++tick), 24, 80);
		};
		draw();
		const stream = canvas.captureStream(12);
		const intervalId = window.setInterval(draw, 1000 / 12);
		for (const track of stream.getVideoTracks()) {
			track.addEventListener(
				"ended",
				() => window.clearInterval(intervalId),
				{ once: true },
			);
		}
		return stream;
	};
})();`;

export const MEDIA_FAULT_SCRIPT = `(() => {
	const localTracks = { audio: [], video: [] };
	const originalGetUserMedia = navigator.mediaDevices?.getUserMedia?.bind(
		navigator.mediaDevices,
	);
	if (originalGetUserMedia) {
		const cheapVideo = ${process.env.E2E_CHEAP_VIDEO === "1"} && !navigator.userAgent.includes("Firefox");
		navigator.mediaDevices.getUserMedia = async (constraints) => {
			const video = cheapVideo && constraints?.video
				? { ...(constraints.video === true ? {} : constraints.video), width: { ideal: ${process.env.E2E_VIDEO_WIDTH ?? 640} }, height: { ideal: ${Number(process.env.E2E_VIDEO_WIDTH ?? 640) * 9 / 16} }, frameRate: { ideal: ${process.env.E2E_VIDEO_FPS ?? 10}, max: ${process.env.E2E_VIDEO_FPS ?? 10} } }
				: constraints?.video;
			const stream = await originalGetUserMedia({ ...constraints, video });
			for (const track of stream.getTracks()) localTracks[track.kind]?.push(track);
			return stream;
		};
	}

	window.__meetMediaFaults = {
		latestLocalTrackId(kind) {
			return [...localTracks[kind]].reverse().find((track) => track.readyState === "live")?.id ?? null;
		},
		stopLatestLocalTrack(kind) {
			const track = [...localTracks[kind]].reverse().find((item) => item.readyState === "live");
			if (!track) return null;
			track.stop();
			track.dispatchEvent(new Event("ended"));
			return track.id;
		},
	};
})();`;
