const send_reply = require("./acknowledge");

const REVOCATION_DELIVERED_MS = 1000;

const suite_handlers = (socket) => {
	socket.onAnyOutgoing((event) => {
		if (event !== "suite_session_ended") return;
		setTimeout(() => socket.conn.close(), REVOCATION_DELIVERED_MS);
	});

	socket.on("guest_subscribe", async (payload, untrustedAcknowledge) => {
		function acknowledge(reply) {
			send_reply(untrustedAcknowledge, reply);
		}

		try {
			const validation = await validate_guest(socket, payload);
			if (!validation.ok) {
				acknowledge(validation);
				return;
			}
			await socket.join(guest_room(payload.guest_id));
			const currentValidation = await validate_guest(socket, payload);
			if (!currentValidation.ok) {
				await socket.leave(guest_room(payload.guest_id));
				acknowledge(currentValidation);
				return;
			}
			acknowledge(currentValidation);
		} catch (error) {
			console.error("[suite realtime] guest subscribe failed", error);
			acknowledge({ ok: false, error: "validation_failed" });
		}
	});

	socket.on("guest_unsubscribe", async (payload, untrustedAcknowledge) => {
		function acknowledge(reply) {
			send_reply(untrustedAcknowledge, reply);
		}

		try {
			const validation = await validate_guest(socket, payload);
			if (!validation.ok && !validation.status) {
				acknowledge(validation);
				return;
			}
			await socket.leave(guest_room(payload.guest_id));
			acknowledge({
				ok: true,
				...(validation.status && { status: validation.status }),
			});
		} catch (error) {
			console.error("[suite realtime] guest unsubscribe failed", error);
			acknowledge({ ok: false, error: "validation_failed" });
		}
	});

	try {
		require("./collab")(socket);
	} catch (error) {
		console.error("collab handlers failed", error);
	}
};

const GUEST_STATUSES = new Set([
	"pending",
	"admitted",
	"expired",
	"rejected",
	"banned",
]);

const validate_guest = async (socket, payload) => {
	if (
		!payload ||
		typeof payload !== "object" ||
		typeof payload.guest_id !== "string" ||
		!payload.guest_id.startsWith("guest_") ||
		payload.guest_id.length < 10 ||
		typeof payload.meeting_id !== "string" ||
		!payload.meeting_id ||
		typeof payload.guest_session_token !== "string" ||
		!payload.guest_session_token
	) {
		return { ok: false, error: "invalid_request" };
	}

	try {
		const body = new URLSearchParams({
			guest_id: payload.guest_id,
			meeting_id: payload.meeting_id,
			guest_session_token: payload.guest_session_token,
		});
		const response = await socket.frappe_request(
			"/api/v2/method/suite.meet.api.meeting.validate_guest_session",
			{},
			{ method: "POST", body },
		);
		const bodyData = await response.json();
		const status = GUEST_STATUSES.has(bodyData?.data?.status)
			? bodyData.data.status
			: undefined;
		return bodyData?.data?.valid === true
			? { ok: true, ...(status && { status }) }
			: { ok: false, error: "unauthorized", ...(status && { status }) };
	} catch (error) {
		console.error("[suite realtime] guest validation failed", error);
		return { ok: false, error: "validation_failed" };
	}
};

const guest_room = (guest_id) => `guest:${guest_id}`;

module.exports = suite_handlers;
