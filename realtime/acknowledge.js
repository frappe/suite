function send_reply(acknowledge, reply) {
	if (typeof acknowledge !== "function") return;

	try {
		Promise.resolve(acknowledge(reply)).catch(() => {});
	} catch {}
}

module.exports = send_reply;
