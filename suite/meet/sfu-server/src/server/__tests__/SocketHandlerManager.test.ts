import { fromPartial } from '@total-typescript/shoehorn';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	createManager,
	createMockSocket,
	type MockSocket,
} from './test-helpers';

function connectFullSocket(
	harness: ReturnType<typeof createManager>,
	overrides: Partial<MockSocket> = {},
): MockSocket {
	const socket = harness.createSocket(overrides);
	harness.connect(socket);
	return socket;
}

function emitJoin(
	socket: MockSocket,
	opts: {
		roomId?: string;
		name?: string;
		userId?: string;
		avatar?: string;
		isGuest?: boolean;
		audioEnabled?: boolean;
		videoEnabled?: boolean;
		e2ee?: { enabled?: boolean; capability?: { supported?: boolean } };
		connectionId?: string;
		conflictId?: string;
	} = {},
	callback: (result: unknown) => void = () => {},
): void {
	socket.fire(
		'join_room',
		{
			roomId: opts.roomId ?? 'room-1',
			connectionId: opts.connectionId,
			conflictId: opts.conflictId,
			userData: {
				name: opts.name ?? 'Alice',
				userId: opts.userId ?? 'user-1',
				avatar: opts.avatar ?? '',
				is_guest: opts.isGuest ?? false,
			},
			mediaState: {
				audio_enabled: opts.audioEnabled ?? true,
				video_enabled: opts.videoEnabled ?? true,
			},
			e2ee: opts.e2ee,
		},
		callback,
	);
}

afterEach(() => {
	vi.useRealTimers();
});

describe('network quality participant identity', () => {
	function reportQuality(
		harness: ReturnType<typeof createManager>,
		roomId: string,
		peerId: string,
	) {
		const listener = vi.mocked(harness.mediasoup.onNetworkQualityUpdate).mock
			.calls[0]?.[0];
		if (!listener)
			throw new Error('Network quality listener was not registered');
		listener(roomId, peerId, 'poor');
	}

	it('addresses quality updates to the authenticated participant, not its media socket', async () => {
		const harness = createManager();
		const socket = connectFullSocket(harness, {
			id: 'media-socket',
			userId: 'alice@example.test',
		});
		emitJoin(socket);
		await new Promise((resolve) => setImmediate(resolve));

		reportQuality(harness, 'room-1', 'media-socket');

		expect(socket.emitCalls).toContainEqual({
			event: 'network_quality_update',
			data: { participantId: 'alice@example.test', quality: 'poor' },
		});
	});

	it('ignores late scores from a replaced connection but accepts its current owner', async () => {
		const harness = createManager();
		const stale = connectFullSocket(harness, {
			id: 'old-socket',
			userId: 'user-1',
		});
		emitJoin(stale, { connectionId: 'stable-device' });
		await new Promise((resolve) => setImmediate(resolve));
		const current = connectFullSocket(harness, {
			id: 'new-socket',
			userId: 'user-1',
		});
		emitJoin(current, { connectionId: 'stable-device' });
		await new Promise((resolve) => setImmediate(resolve));

		reportQuality(harness, 'room-1', 'old-socket');
		expect(
			current.emitCalls.filter(
				(call) => call.event === 'network_quality_update',
			),
		).toEqual([]);
		reportQuality(harness, 'room-1', 'new-socket');
		expect(current.emitCalls).toContainEqual({
			event: 'network_quality_update',
			data: { participantId: 'user-1', quality: 'poor' },
		});
	});

	it('ignores scores from unknown peers, other rooms, and nonparticipant scopes', async () => {
		const harness = createManager();
		const socket = connectFullSocket(harness);
		emitJoin(socket);
		await new Promise((resolve) => setImmediate(resolve));
		connectFullSocket(harness, {
			id: 'recorder-socket',
			peerId: 'recorder-peer',
			scope: 'recording',
			roomId: 'room-1',
			participantId: 'recorder:job',
		});

		reportQuality(harness, 'room-1', 'unknown-peer');
		reportQuality(harness, 'different-room', socket.peerId!);
		reportQuality(harness, 'room-1', 'recorder-peer');

		expect(
			socket.emitCalls.filter(
				(call) => call.event === 'network_quality_update',
			),
		).toEqual([]);
	});
});

describe('SocketHandlerManager characterization', () => {
	it('middleware rejects sockets when authentication fails', () => {
		const harness = createManager();
		const socket = createMockSocket();
		const next = vi.fn();

		harness.authManager.authenticateSocket.mockReturnValue(false);
		harness.io.middlewareFn?.(socket, next);

		expect(next).toHaveBeenCalledWith(expect.any(Error));
		expect(next.mock.calls[0]?.[0].message).toBe('Authentication failed');
	});

	it('middleware proceeds without an error when authentication succeeds', () => {
		const harness = createManager();
		const socket = createMockSocket();
		const next = vi.fn();

		harness.authManager.authenticateSocket.mockReturnValue(true);
		harness.io.middlewareFn?.(socket, next);

		expect(next).toHaveBeenCalledWith();
	});

	it('allows plain transports only when runtime configuration enables them', async () => {
		const productionHarness = createManager();
		const productionSocket = connectFullSocket(productionHarness);
		const productionCallback = vi.fn();
		productionSocket.fire('create_plain_transport', {}, productionCallback);
		await new Promise((resolve) => setImmediate(resolve));

		expect(productionCallback).toHaveBeenCalledWith({
			success: false,
			error: 'PlainTransport creation is not allowed in this environment',
		});

		const developmentHarness = createManager(undefined, {
			mode: 'development',
			allowPlainTransport: true,
			bypassRateLimits: true,
		});
		const developmentSocket = connectFullSocket(developmentHarness);
		const developmentCallback = vi.fn();
		developmentSocket.fire('create_plain_transport', {}, developmentCallback);
		await new Promise((resolve) => setImmediate(resolve));

		expect(developmentCallback).toHaveBeenCalledWith({
			success: true,
			id: 'plain-1',
		});
	});

	it('denies producer and token-refresh handlers to recording scope', async () => {
		const harness = createManager();
		const socket = connectFullSocket(harness, {
			scope: 'recording',
			recordingProofComplete: true,
		});
		const denied = new Error('Insufficient scope for full access');
		harness.authManager.ensureFullAccess.mockImplementation(() => {
			throw denied;
		});
		const producerCallback = vi.fn();
		const refreshCallback = vi.fn();

		socket.fire(
			'create_producer',
			{ kind: 'video', rtpParameters: {}, transportId: 'recv-1' },
			producerCallback,
		);
		socket.fire('auth:update_token', { token: 'replacement' }, refreshCallback);
		await new Promise((resolve) => setImmediate(resolve));

		expect(producerCallback).toHaveBeenCalledWith({
			success: false,
			error: denied.message,
		});
		expect(refreshCallback).toHaveBeenCalledWith({
			success: false,
			error: 'Token refresh is unavailable for recording',
		});
		expect(harness.mediasoup.createProducer).not.toHaveBeenCalled();
	});

	it('denies recording scope from all participant mutation surfaces', async () => {
		const harness = createManager();
		const socket = connectFullSocket(harness, {
			scope: 'recording',
			recordingProofComplete: true,
			roomId: 'room-1',
			participantId: 'recorder:recording-1',
			userId: 'recorder:recording-1',
		});
		const denied = new Error('Insufficient scope for full access');
		harness.authManager.ensureFullAccess.mockImplementation(() => {
			throw denied;
		});
		const callbackEvents: Array<[string, unknown]> = [
			['close_producer', { producerId: 'producer-1' }],
			['pause_producer', { producerId: 'producer-1' }],
			['resume_producer', { producerId: 'producer-1' }],
			['create_plain_transport', {}],
			['chat:send', { message: 'nope' }],
			['chat:react', { messageId: 'message-1', emoji: '👍', active: true }],
			['poll:create', { question: 'q', options: [{ text: 'a' }] }],
			['poll:vote', { pollId: 'poll-1', optionId: 'option-1' }],
			['poll:sync_encrypted', { pollId: 'p', question: 'q', options: [] }],
			['raise_hand', { raised: true }],
		];
		for (const [event, data] of callbackEvents) {
			const callback = vi.fn();
			socket.fire(event, data, callback);
			await new Promise((resolve) => setImmediate(resolve));
			expect(callback, event).toHaveBeenCalledWith({
				success: false,
				error: expect.any(String),
			});
		}

		for (const [event, data] of [
			['chat:toggle_restriction', { enabled: true }],
			['reaction:send', { reaction: 'wave' }],
			['media_control', { action: 'mute' }],
			['host_control', { action: 'mute_all' }],
			['screen_share', { action: 'start_share', shareData: {} }],
			['client_telemetry', { event: 'media_stall', media: 'video' }],
		] satisfies Array<[string, unknown]>) {
			socket.fire(event, data);
		}
		await new Promise((resolve) => setImmediate(resolve));

		expect(harness.mediasoup.assertProducerAccess).not.toHaveBeenCalled();
		expect(harness.mediasoup.createPlainTransport).not.toHaveBeenCalled();
		expect(harness.mediasoup.applyMediaControl).not.toHaveBeenCalled();
		expect(socket.emitCalls).not.toContainEqual(
			expect.objectContaining({ event: 'e2ee:epoch' }),
		);
		vi.unstubAllEnvs();
	});

	it('denies recorder send transport while allowing the receive-only path', async () => {
		const harness = createManager();
		const socket = connectFullSocket(harness, {
			scope: 'recording',
			recordingProofComplete: true,
			userId: 'recorder:recording-1',
		});
		const sendCallback = vi.fn();
		const recvCallback = vi.fn();

		socket.fire('create_webrtc_transport', { direction: 'send' }, sendCallback);
		socket.fire('create_webrtc_transport', { direction: 'recv' }, recvCallback);
		await new Promise((resolve) => setImmediate(resolve));

		expect(sendCallback).toHaveBeenCalledWith({
			success: false,
			error: 'Recorder send transports are not permitted',
		});
		expect(recvCallback).toHaveBeenCalledWith(
			expect.objectContaining({ success: true }),
		);

		const connectCallback = vi.fn();
		const restartCallback = vi.fn();
		socket.fire(
			'connect_webrtc_transport',
			{ transportId: 'transport-1', dtlsParameters: {} },
			connectCallback,
		);
		socket.fire(
			'restart_webrtc_transport_ice',
			{ transportId: 'transport-1' },
			restartCallback,
		);
		await new Promise((resolve) => setImmediate(resolve));
		expect(connectCallback).toHaveBeenCalledWith({ success: true });
		expect(restartCallback).toHaveBeenCalledWith(
			expect.objectContaining({ success: true }),
		);
		expect(harness.mediasoup.connectWebRtcTransport).toHaveBeenCalledWith(
			'transport-1',
			{},
			'room-1',
			'recorder:recording-1',
			'recv',
		);
	});

	it('rejects recorder connect and restart for untracked transports', async () => {
		const harness = createManager();
		const socket = connectFullSocket(harness, {
			scope: 'recording',
			recordingProofComplete: true,
			userId: 'recorder:recording-1',
			roomId: 'room-1',
		});
		const connectCallback = vi.fn();
		const restartCallback = vi.fn();

		socket.fire(
			'connect_webrtc_transport',
			{ transportId: 'foreign', dtlsParameters: {} },
			connectCallback,
		);
		socket.fire(
			'restart_webrtc_transport_ice',
			{ transportId: 'foreign' },
			restartCallback,
		);
		await new Promise((resolve) => setImmediate(resolve));

		expect(connectCallback).toHaveBeenCalledWith({
			success: false,
			error: 'Recorder may connect only its receive transport',
		});
		expect(restartCallback).toHaveBeenCalledWith({
			success: false,
			error: 'Recorder may restart only its receive transport',
		});
		expect(harness.mediasoup.connectWebRtcTransport).not.toHaveBeenCalled();
		expect(harness.mediasoup.restartWebRtcTransportIce).not.toHaveBeenCalled();
	});

	it('leave_room fully removes recorder membership and media resources', async () => {
		vi.useFakeTimers();
		const harness = createManager();
		const socket = connectFullSocket(harness, {
			id: 'recorder-socket',
			scope: 'recording',
			recordingProofComplete: true,
			userId: 'recorder:recording-1',
			recordingClaims: fromPartial({
				recording_id: 'recording-1',
				recorder_job_id: 'job-1',
			}),
		});
		const joinCallback = vi.fn();
		socket.fire('recording:join', { roomId: 'room-1' }, joinCallback);
		await vi.advanceTimersByTimeAsync(0);

		socket.fire('leave_room');
		await vi.advanceTimersByTimeAsync(60_000);

		expect(joinCallback).toHaveBeenCalledWith({ success: true });
		expect(harness.mediasoup.removePeer).toHaveBeenCalledWith(
			'room-1',
			'recorder:recording-1',
		);
		expect(harness.io.socketsAdapterRooms.get('room-1')).not.toContain(
			socket.id,
		);
		expect(
			harness.io.socketsAdapterRooms.get('room-1:recorders'),
		).not.toContain(socket.id);
		expect(harness.mediasoup.closeRoom).toHaveBeenCalledWith('room-1');
		harness.manager.stop();
		vi.useRealTimers();
	});

	it('recording:join sends raised hands that predate the recorder', async () => {
		const harness = createManager();
		const participant = connectFullSocket(harness, {
			id: 'participant-socket',
			userId: 'participant-1',
		});
		emitJoin(participant, { userId: 'participant-1' });
		await new Promise((resolve) => setImmediate(resolve));
		participant.fire('raise_hand', { raised: true }, vi.fn());

		const recorder = connectFullSocket(harness, {
			id: 'recorder-socket',
			scope: 'recording',
			recordingProofComplete: true,
			userId: 'recorder:recording-1',
			recordingClaims: fromPartial({
				recording_id: 'recording-1',
				recorder_job_id: 'job-1',
			}),
		});
		recorder.fire('recording:join', { roomId: 'room-1' }, vi.fn());
		await new Promise((resolve) => setImmediate(resolve));

		expect(recorder.emitCalls).toContainEqual({
			event: 'existing_raised_hands',
			data: { hands: { 'participant-1': expect.any(String) } },
		});
	});

	it('recording:join rolls back recorder and media membership when peer creation fails', async () => {
		const harness = createManager();
		const recorder = connectFullSocket(harness, {
			id: 'recorder-rollback',
			scope: 'recording',
			recordingProofComplete: true,
			userId: 'recorder:rollback',
			recordingClaims: fromPartial({
				recording_id: 'recording-rollback',
				recorder_job_id: 'job-rollback',
			}),
		});
		const registry = harness.manager['registry'];
		registry.activateRecorder(recorder, 'recording-rollback', 'job-rollback');
		vi.mocked(harness.mediasoup.addPeer).mockRejectedValueOnce(
			new Error('injected peer fault'),
		);
		const callback = vi.fn();

		recorder.fire('recording:join', { roomId: 'room-1' }, callback);
		await new Promise((resolve) => setImmediate(resolve));

		expect(callback).toHaveBeenCalledWith({
			success: false,
			error: 'injected peer fault',
		});
		expect(harness.mediasoup.removePeer).toHaveBeenCalledWith(
			'room-1',
			'recorder:rollback',
		);
		expect(recorder.roomId).toBeUndefined();
		expect(recorder.participantId).toBeUndefined();
		expect(harness.io.socketsAdapterRooms.get('room-1')).not.toContain(
			recorder.id,
		);
		expect(
			harness.io.socketsAdapterRooms.get('room-1:recorders'),
		).not.toContain(recorder.id);
		expect(registry.getRecorderSockets('room-1')).toEqual([]);
		expect(registry.isRecorderPeer('room-1', 'recorder:rollback')).toBe(false);

		const retryCallback = vi.fn();
		recorder.fire('recording:join', { roomId: 'room-1' }, retryCallback);
		await new Promise((resolve) => setImmediate(resolve));
		expect(retryCallback).toHaveBeenCalledWith({ success: true });
		expect(registry.isJoinedActiveRecorder(recorder, 'room-1')).toBe(true);
	});

	it('disconnects an unproved recorder after ten seconds and clears the timer on proof', async () => {
		vi.useFakeTimers();
		const grantManager = {
			createChallenge: vi.fn(() => ({ nonce: 'challenge' })),
			verifyProofAndConsume: vi.fn().mockResolvedValue(2_000_000_000),
		};
		const harness = createManager(fromPartial(grantManager));
		const unproved = harness.createSocket({
			id: 'unproved',
			scope: 'recording',
			recordingClaims: fromPartial({
				recording_id: 'recording-1',
				recorder_job_id: 'job-1',
			}),
		});
		const unprovedDisconnect = vi.spyOn(unproved, 'disconnect');
		harness.connect(unproved);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(unprovedDisconnect).toHaveBeenCalledWith(true);

		const proved = harness.createSocket({
			id: 'proved',
			scope: 'recording',
			recordingClaims: fromPartial({
				recording_id: 'recording-2',
				recorder_job_id: 'job-2',
			}),
		});
		const provedDisconnect = vi.spyOn(proved, 'disconnect');
		harness.connect(proved);
		proved.fire(
			'recording:proof',
			{ protocol_version: 1, signature: 'valid' },
			vi.fn(),
		);
		await vi.runAllTicks();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(provedDisconnect).not.toHaveBeenCalled();
		vi.useRealTimers();
	});

	it('disconnects an unproved recorder before any handler can observe room state', () => {
		const grantManager = {
			createChallenge: vi.fn(() => ({ nonce: 'challenge' })),
			verifyProofAndConsume: vi.fn(),
		};
		const harness = createManager(fromPartial(grantManager));
		const socket = connectFullSocket(harness, {
			scope: 'recording',
			recordingClaims: fromPartial({
				recording_id: 'recording-1',
				recorder_job_id: 'job-1',
			}),
		});
		const disconnect = vi.spyOn(socket, 'disconnect');
		const next = vi.fn();

		socket.packetMiddleware?.(
			['get_router_rtp_capabilities', {}, vi.fn()],
			next,
		);

		expect(disconnect).toHaveBeenCalledWith(true);
		expect(next).not.toHaveBeenCalled();
		expect(harness.mediasoup.createRoom).not.toHaveBeenCalled();
	});

	it('releases a proved recorder that disconnects before joining', async () => {
		const grantManager = {
			createChallenge: vi.fn(() => ({ nonce: 'challenge' })),
			verifyProofAndConsume: vi.fn().mockResolvedValue(2_000_000_000),
		};
		const harness = createManager(fromPartial(grantManager));
		const first = connectFullSocket(harness, {
			id: 'first',
			scope: 'recording',
			recordingClaims: fromPartial({
				recording_id: 'recording-1',
				recorder_job_id: 'job-1',
			}),
		});
		const firstProof = vi.fn();
		first.fire(
			'recording:proof',
			{ protocol_version: 1, signature: 'valid' },
			firstProof,
		);
		await new Promise((resolve) => setImmediate(resolve));
		expect(firstProof).toHaveBeenCalledWith({
			protocol_version: 1,
			success: true,
		});

		first.fire('disconnect', 'client namespace disconnect');
		await new Promise((resolve) => setImmediate(resolve));
		const replacement = connectFullSocket(harness, {
			id: 'replacement',
			scope: 'recording',
			recordingClaims: fromPartial({
				recording_id: 'recording-1',
				recorder_job_id: 'job-2',
			}),
		});
		const replacementProof = vi.fn();
		replacement.fire(
			'recording:proof',
			{ protocol_version: 1, signature: 'valid' },
			replacementProof,
		);
		await new Promise((resolve) => setImmediate(resolve));

		expect(replacementProof).toHaveBeenCalledWith({
			protocol_version: 1,
			success: true,
		});
	});

	it.each([
		{ signature: 'valid' },
		{ protocol_version: 2, signature: 'valid' },
		{ protocol_version: 1, signature: 'valid', extra: true },
	])('rejects a non-contract recording proof before verification %#', async (proof) => {
		const grantManager = {
			createChallenge: vi.fn(() => ({
				protocol_version: 1,
				nonce: 'challenge',
			})),
			verifyProofAndConsume: vi.fn(),
		};
		const harness = createManager(fromPartial(grantManager));
		const socket = connectFullSocket(harness, {
			scope: 'recording',
			recordingClaims: fromPartial({
				recording_id: 'recording-1',
				recorder_job_id: 'job-1',
			}),
		});
		const callback = vi.fn();

		socket.fire('recording:proof', proof, callback);
		await new Promise((resolve) => setImmediate(resolve));

		expect(grantManager.verifyProofAndConsume).not.toHaveBeenCalled();
		expect(callback).toHaveBeenCalledWith({
			protocol_version: 1,
			success: false,
			reason_code: 'invalid_proof',
			diagnostic: 'Invalid recording proof',
		});
		expect(socket.recordingProofComplete).not.toBe(true);
	});

	it('join_room with scope:full adds the socket to fullAccessSockets, calls mediasoup.createRoom + addPeer, and emits existing_raised_hands to the joiner', async () => {
		const harness = createManager(
			undefined,
			undefined,
			undefined,
			fromPartial({
				setEmitToSockets: vi.fn(),
			}),
		);
		const socket = connectFullSocket(harness, { id: 'sock-A' });

		emitJoin(socket);

		await new Promise((r) => setImmediate(r));

		expect(harness.mediasoup.createRoom).toHaveBeenCalledTimes(1);
		expect(harness.mediasoup.createRoom).toHaveBeenCalledWith(
			'room-1',
			expect.any(Function),
		);
		const onActiveSpeaker = vi.mocked(harness.mediasoup.createRoom).mock
			.calls[0][1]!;
		harness.mediasoup.getRoomPeers = vi
			.fn()
			.mockReturnValue(new Map([['sock-A', { info: { userId: 'user-1' } }]]));
		onActiveSpeaker('room-1', ['sock-A']);
		expect(socket.emitCalls).toContainEqual({
			event: 'active_speaker',
			data: { participantIds: ['user-1'] },
		});
		expect(harness.mediasoup.addPeer).toHaveBeenCalledWith(
			'room-1',
			'sock-A',
			expect.objectContaining({
				userId: 'user-1',
				name: 'Alice',
				audio_enabled: true,
				video_enabled: true,
			}),
		);
		expect(socket.joinCalls).toContain('room-1');

		const existingHands = socket.emitCalls.find(
			(c) => c.event === 'existing_raised_hands',
		);
		expect(existingHands).toBeDefined();
		expect(existingHands?.data).toEqual({ hands: {} });

		const participantJoined = socket.emitCalls.find(
			(c) => c.event === 'participant_joined',
		);
		expect(participantJoined).toBeDefined();
		expect(participantJoined?.data).toEqual(
			expect.objectContaining({
				roomId: 'room-1',
				participantId: 'user-1',
				userData: expect.objectContaining({ userId: 'user-1', name: 'Alice' }),
			}),
		);
	});

	it('derives guest participant metadata from the signed socket identity', async () => {
		const harness = createManager();
		const socket = connectFullSocket(harness, {
			id: 'malicious-guest',
			userId: 'guest_1',
			isGuest: true,
		});

		emitJoin(socket, { userId: 'guest_1', isGuest: false });
		await new Promise((resolve) => setImmediate(resolve));

		expect(harness.mediasoup.addPeer).toHaveBeenCalledWith(
			'room-1',
			'malicious-guest',
			expect.objectContaining({ is_guest: true }),
		);
	});

	it('returns a structured conflict without disrupting the incumbent connection', async () => {
		const harness = createManager();
		const incumbent = connectFullSocket(harness, {
			id: 'incumbent-socket',
			userId: 'user-1',
		});
		emitJoin(incumbent, { connectionId: 'device-1' });
		await new Promise((resolve) => setImmediate(resolve));
		incumbent.emitCalls.length = 0;
		const disconnect = vi.spyOn(incumbent, 'disconnect');

		const challenger = connectFullSocket(harness, {
			id: 'challenger-socket',
			userId: 'user-1',
		});
		const callback = vi.fn();
		emitJoin(challenger, { connectionId: 'device-2' }, callback);
		await new Promise((resolve) => setImmediate(resolve));

		expect(callback).toHaveBeenCalledWith({
			success: false,
			error: 'Another device is already connected',
			code: 'PARTICIPANT_CONNECTION_CONFLICT',
			details: { conflictId: expect.any(String) },
		});
		expect(disconnect).not.toHaveBeenCalled();
		expect(incumbent.emitCalls).not.toContainEqual(
			expect.objectContaining({ event: 'participant_connection_replaced' }),
		);
		expect(harness.mediasoup.addPeer).toHaveBeenCalledTimes(1);
		expect(challenger.roomId).toBeUndefined();
	});

	it('join_room with scope:presence-preview tracks the socket in previewSockets, skips mediasoup.addPeer, and still emits existing_raised_hands', async () => {
		const harness = createManager();
		const socket = createMockSocket({
			scope: 'presence-preview',
			userId: 'preview-1',
			userName: 'Watcher',
			meetingId: 'room-1',
			id: 'sock-P',
		});
		harness.connect(socket);

		emitJoin(socket, { name: 'Watcher', userId: 'preview-1' });

		await new Promise((r) => setImmediate(r));

		expect(harness.mediasoup.createRoom).not.toHaveBeenCalled();
		expect(harness.mediasoup.addPeer).not.toHaveBeenCalled();
		expect(socket.joinCalls).toContain('room-1');
		expect(
			socket.emitCalls.some((c) => c.event === 'existing_raised_hands'),
		).toBe(true);
		expect(socket.emitCalls.some((c) => c.event === 'participant_joined')).toBe(
			false,
		);
	});

	it('tells a preview socket when its user already has a participant connection', async () => {
		const harness = createManager();
		harness.mediasoup.getRoomParticipants = vi.fn(() => []);
		const participant = connectFullSocket(harness, {
			id: 'participant-socket',
			userId: 'user-1',
		});
		emitJoin(participant, { connectionId: 'device-1' });
		await new Promise((r) => setImmediate(r));

		const preview = connectFullSocket(harness, {
			id: 'preview-socket',
			scope: 'presence-preview',
			userId: 'user-1',
		});
		emitJoin(preview, { userId: 'preview-1' });
		await new Promise((r) => setImmediate(r));

		const callback = vi.fn();
		preview.fire('get_room_participants', {}, callback);
		await new Promise((r) => setImmediate(r));

		expect(callback).toHaveBeenCalledWith(
			expect.objectContaining({
				success: true,
				isCurrentUserPresent: true,
			}),
		);
	});

	it('join_room does not add pending encrypted non-host joiners to the e2ee roster', async () => {
		const harness = createManager();
		const socket = connectFullSocket(harness, {
			id: 'sock-joiner',
			userId: 'joiner-1',
			e2eeRequired: true,
			isHost: false,
		});

		emitJoin(socket, {
			userId: 'joiner-1',
			e2ee: { enabled: true, capability: { supported: true } },
		});
		await new Promise((r) => setImmediate(r));

		expect(socket.senderId).toBeTypeOf('number');
		expect(await harness.roster.get('room-1', socket.senderId ?? -1)).toBe(
			undefined,
		);
	});

	it('join_room reports e2ee admission failures after the join callback succeeds', async () => {
		const harness = createManager();
		const socket = connectFullSocket(harness, {
			id: 'sock-failed-e2ee-admission',
			userId: 'failed-admission-member',
			e2eeRequired: true,
			isHost: false,
		});
		vi.spyOn(harness.roster, 'list').mockRejectedValueOnce(
			new Error('roster unavailable'),
		);

		const callback = vi.fn();
		socket.fire(
			'join_room',
			{
				roomId: 'room-1',
				userData: {
					name: 'Failed Admission',
					userId: 'failed-admission-member',
					avatar: '',
					is_guest: false,
				},
				mediaState: {
					audio_enabled: true,
					video_enabled: true,
				},
				e2ee: { enabled: true, capability: { supported: true } },
			},
			callback,
		);
		await new Promise((r) => setImmediate(r));
		await new Promise((r) => setImmediate(r));

		expect(callback).toHaveBeenCalledWith({
			success: true,
			senderId: socket.senderId,
		});
		expect(socket.emitCalls).toContainEqual({
			event: 'e2ee:epoch',
			data: expect.objectContaining({
				type: 'join-status',
				status: 'failed',
				message:
					'Could not set up encryption for this meeting. Please leave and try again.',
			}),
		});
	});

	it('join_room tells a lone encrypted non-host to wait for the host', async () => {
		const harness = createManager();
		const socket = connectFullSocket(harness, {
			id: 'sock-returning-member',
			userId: 'returning-member',
			e2eeRequired: true,
			isHost: false,
		});

		emitJoin(socket, {
			userId: 'returning-member',
			e2ee: { enabled: true, capability: { supported: true } },
		});
		await new Promise((r) => setImmediate(r));

		expect(socket.emitCalls).toContainEqual({
			event: 'e2ee:epoch',
			data: expect.objectContaining({
				type: 'join-status',
				status: 'pending',
				reason: 'waiting-for-host',
				message:
					'This encrypted meeting needs the host to join before others can enter.',
			}),
		});
	});

	it('join_room asks a lone encrypted host to start encryption with genesis', async () => {
		const harness = createManager();
		const socket = connectFullSocket(harness, {
			id: 'sock-returning-host',
			userId: 'host-1',
			e2eeRequired: true,
			isHost: true,
		});

		emitJoin(socket, {
			userId: 'host-1',
			e2ee: { enabled: true, capability: { supported: true } },
		});
		await new Promise((r) => setImmediate(r));

		expect(socket.emitCalls).toContainEqual({
			event: 'e2ee:epoch',
			data: expect.objectContaining({
				type: 'genesis-request',
				epochNumber: 1,
				message: 'Starting encryption for this meeting.',
			}),
		});
	});

	it('join_room lets the host start encryption after a non-host is already waiting', async () => {
		const harness = createManager();
		const nonHost = connectFullSocket(harness, {
			id: 'sock-waiting-member',
			userId: 'waiting-member',
			e2eeRequired: true,
			isHost: false,
		});
		emitJoin(nonHost, {
			userId: 'waiting-member',
			e2ee: { enabled: true, capability: { supported: true } },
		});
		await new Promise((r) => setImmediate(r));

		nonHost.emitCalls.length = 0;
		const host = connectFullSocket(harness, {
			id: 'sock-returning-host-after-member',
			userId: 'host-1',
			e2eeRequired: true,
			isHost: true,
		});
		emitJoin(host, {
			userId: 'host-1',
			e2ee: { enabled: true, capability: { supported: true } },
		});
		await new Promise((r) => setImmediate(r));

		expect(host.emitCalls).toContainEqual({
			event: 'e2ee:epoch',
			data: expect.objectContaining({
				type: 'genesis-request',
				epochNumber: 1,
			}),
		});
		expect(host.emitCalls).not.toContainEqual({
			event: 'e2ee:epoch',
			data: expect.objectContaining({ type: 'key-package-request' }),
		});
		expect(nonHost.emitCalls).toContainEqual({
			event: 'e2ee:epoch',
			data: expect.objectContaining({
				type: 'key-package-request',
				epochNumber: 1,
				reason: 'join',
			}),
		});
	});

	it('join_room admits a returning encrypted host through the normal join flow when members are already admitted', async () => {
		const harness = createManager();
		await harness.roster.add('room-1', {
			participantId: 'member-1',
			senderId: 9,
			isHost: false,
			joinedAt: 1,
		});
		const host = connectFullSocket(harness, {
			id: 'sock-returning-host-with-members',
			userId: 'host-1',
			e2eeRequired: true,
			isHost: true,
		});

		emitJoin(host, {
			userId: 'host-1',
			e2ee: { enabled: true, capability: { supported: true } },
		});
		await new Promise((r) => setImmediate(r));

		expect(host.emitCalls).toContainEqual({
			event: 'e2ee:epoch',
			data: expect.objectContaining({
				type: 'key-package-request',
				epochNumber: 1,
				reason: 'join',
			}),
		});
		expect(host.emitCalls).not.toContainEqual({
			event: 'e2ee:epoch',
			data: expect.objectContaining({
				type: 'key-package-request',
				reason: 'enable',
			}),
		});
	});

	it('join_room returns an authentication error when socket identity fields are missing', async () => {
		const harness = createManager();
		const socket = connectFullSocket(harness, {
			userId: undefined,
			meetingId: undefined,
		});
		const callback = vi.fn();

		socket.fire(
			'join_room',
			{
				roomId: 'room-1',
				userData: {
					name: 'Alice',
					userId: 'user-1',
					avatar: '',
					is_guest: false,
				},
				mediaState: {
					audio_enabled: true,
					video_enabled: true,
				},
			},
			callback,
		);
		await new Promise((r) => setImmediate(r));

		expect(callback).toHaveBeenCalledWith({
			success: false,
			error: 'Authentication required',
		});
		expect(harness.mediasoup.createRoom).not.toHaveBeenCalled();
	});

	it('cleans a human-empty room after a full join fails after claiming occupancy', async () => {
		vi.useFakeTimers();
		const harness = createManager();
		const socket = connectFullSocket(harness);
		const callback = vi.fn();
		vi.spyOn(harness.roster, 'add').mockRejectedValueOnce(
			new Error('roster unavailable'),
		);

		emitJoin(socket, {}, callback);
		await vi.advanceTimersByTimeAsync(0);

		expect(callback).toHaveBeenCalledWith({
			success: false,
			error: 'roster unavailable',
		});
		expect(harness.mediasoup.closeRoom).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(60_000);
		expect(harness.mediasoup.closeRoom).toHaveBeenCalledWith('room-1');
		harness.manager.stop();
		vi.useRealTimers();
	});

	it('releases Participant Connection ownership when admission fails so a fresh connection can join', async () => {
		const harness = createManager();
		const failed = connectFullSocket(harness, {
			id: 'sock-failed',
			userId: 'user-1',
		});
		vi.spyOn(harness.roster, 'add').mockRejectedValueOnce(
			new Error('roster unavailable'),
		);
		const failedCallback = vi.fn();

		emitJoin(failed, { connectionId: 'failed-device' }, failedCallback);
		await new Promise((resolve) => setImmediate(resolve));

		expect(failedCallback).toHaveBeenCalledWith({
			success: false,
			error: 'roster unavailable',
		});

		const retry = connectFullSocket(harness, {
			id: 'sock-retry',
			userId: 'user-1',
		});
		const retryCallback = vi.fn();
		emitJoin(retry, { connectionId: 'fresh-device' }, retryCallback);
		await new Promise((resolve) => setImmediate(resolve));

		expect(retryCallback).toHaveBeenCalledWith({
			success: true,
			senderId: retry.senderId,
		});
	});

	it('explicit leave followed by disconnect removes one Participant Connection exactly once', async () => {
		const harness = createManager();
		const observer = connectFullSocket(harness, {
			id: 'sock-observer',
			userId: 'observer-1',
		});
		emitJoin(observer, { userId: 'observer-1', name: 'Observer' });
		const leaving = connectFullSocket(harness, {
			id: 'sock-leaving',
			userId: 'user-1',
		});
		emitJoin(leaving);
		await new Promise((resolve) => setImmediate(resolve));
		observer.emitCalls.length = 0;
		vi.mocked(harness.mediasoup.removePeer).mockClear();

		leaving.fire('leave_room');
		await new Promise((resolve) => setImmediate(resolve));
		leaving.fire('disconnect', 'client namespace disconnect');
		await new Promise((resolve) => setImmediate(resolve));

		expect(harness.mediasoup.removePeer).toHaveBeenCalledTimes(1);
		expect(harness.mediasoup.removePeer).toHaveBeenCalledWith(
			'room-1',
			'sock-leaving',
		);
		expect(
			observer.emitCalls.filter((call) => call.event === 'participant_left'),
		).toHaveLength(1);
		expect(leaving.roomId).toBeUndefined();
	});

	it('does not publish a stale departure after a new Participant Connection joins during cleanup', async () => {
		const harness = createManager();
		const observer = connectFullSocket(harness, {
			id: 'sock-observer',
			userId: 'observer-1',
		});
		emitJoin(observer, { userId: 'observer-1', name: 'Observer' });
		const leaving = connectFullSocket(harness, {
			id: 'sock-leaving',
			userId: 'user-1',
		});
		emitJoin(leaving, { connectionId: 'old-device' });
		await new Promise((resolve) => setImmediate(resolve));

		let finishRosterRemoval = () => {};
		vi.spyOn(harness.roster, 'remove').mockImplementationOnce(
			() =>
				new Promise<void>((resolve) => {
					finishRosterRemoval = resolve;
				}),
		);
		observer.emitCalls.length = 0;
		leaving.fire('leave_room');
		await new Promise((resolve) => setImmediate(resolve));

		const replacement = connectFullSocket(harness, {
			id: 'sock-replacement',
			userId: 'user-1',
		});
		const replacementCallback = vi.fn();
		emitJoin(replacement, { connectionId: 'new-device' }, replacementCallback);
		await new Promise((resolve) => setImmediate(resolve));
		finishRosterRemoval();
		await new Promise((resolve) => setImmediate(resolve));

		expect(replacementCallback).toHaveBeenCalledWith({
			success: true,
			senderId: replacement.senderId,
		});
		expect(
			observer.emitCalls.filter((call) => call.event === 'participant_left'),
		).toHaveLength(0);
	});

	it('finishes Participant Connection cleanup when one resource rejects removal', async () => {
		const harness = createManager();
		const observer = connectFullSocket(harness, {
			id: 'sock-observer',
			userId: 'observer-1',
		});
		emitJoin(observer, { userId: 'observer-1', name: 'Observer' });
		const leaving = connectFullSocket(harness, {
			id: 'sock-leaving',
			userId: 'user-1',
		});
		emitJoin(leaving);
		await new Promise((resolve) => setImmediate(resolve));
		vi.spyOn(harness.roster, 'remove').mockRejectedValueOnce(
			new Error('roster unavailable'),
		);
		observer.emitCalls.length = 0;
		vi.mocked(harness.mediasoup.removePeer).mockClear();

		leaving.fire('leave_room');
		await new Promise((resolve) => setImmediate(resolve));

		expect(harness.mediasoup.removePeer).toHaveBeenCalledWith(
			'room-1',
			'sock-leaving',
		);
		expect(
			observer.emitCalls.filter((call) => call.event === 'participant_left'),
		).toHaveLength(1);
		expect(leaving.roomId).toBeUndefined();
	});

	it('disconnect of a full-access socket removes the peer, broadcasts participant_left, and closes the room after grace when the last human leaves', async () => {
		vi.useFakeTimers();
		const harness = createManager();

		const stay = connectFullSocket(harness, {
			id: 'sock-stay',
			userId: 'stay-1',
		});
		emitJoin(stay, { userId: 'stay-1', name: 'Stay' });
		await vi.advanceTimersByTimeAsync(0);

		const socket = connectFullSocket(harness, {
			id: 'sock-X',
			userId: 'user-1',
		});
		emitJoin(socket);
		await vi.advanceTimersByTimeAsync(0);
		expect(harness.mediasoup.addPeer).toHaveBeenCalled();

		vi.mocked(harness.mediasoup.addPeer).mockClear();
		vi.mocked(harness.mediasoup.removePeer).mockClear();
		vi.mocked(harness.mediasoup.closeRoom).mockClear();
		socket.emitCalls.length = 0;
		stay.emitCalls.length = 0;

		socket.fire('disconnect');
		await vi.advanceTimersByTimeAsync(0);

		expect(harness.mediasoup.removePeer).toHaveBeenCalledWith(
			'room-1',
			'sock-X',
		);
		expect(stay.emitCalls.some((c) => c.event === 'participant_left')).toBe(
			true,
		);
		expect(harness.mediasoup.closeRoom).not.toHaveBeenCalled();

		stay.fire('disconnect');
		await vi.advanceTimersByTimeAsync(59_999);

		expect(harness.mediasoup.removePeer).toHaveBeenCalledWith(
			'room-1',
			'sock-stay',
		);
		expect(harness.mediasoup.closeRoom).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(harness.mediasoup.closeRoom).toHaveBeenCalledWith('room-1');
		harness.manager.stop();
		vi.useRealTimers();
	});

	it('confirmed takeover replaces the incumbent without participant churn and ignores its stale disconnect', async () => {
		const harness = createManager();

		const incumbent = connectFullSocket(harness, {
			id: 'sock-old',
			userId: 'user-1',
		});
		emitJoin(incumbent, { connectionId: 'device-old' });
		await new Promise((r) => setImmediate(r));
		incumbent.emitCalls.length = 0;
		const disconnect = vi.spyOn(incumbent, 'disconnect');

		const challenger = connectFullSocket(harness, {
			id: 'sock-current',
			userId: 'user-1',
		});
		const conflictCallback = vi.fn();
		emitJoin(challenger, { connectionId: 'device-new' }, conflictCallback);
		await new Promise((r) => setImmediate(r));
		const conflictId = conflictCallback.mock.calls[0]?.[0].details.conflictId;
		const takeoverCallback = vi.fn();
		emitJoin(
			challenger,
			{ connectionId: 'device-new', conflictId },
			takeoverCallback,
		);
		await new Promise((r) => setImmediate(r));

		expect(takeoverCallback).toHaveBeenCalledWith({
			success: true,
			senderId: challenger.senderId,
		});
		expect(incumbent.emitCalls).toContainEqual({
			event: 'participant_connection_replaced',
			data: { reason: 'takeover' },
		});
		expect(disconnect).toHaveBeenCalledWith(true);
		expect(
			challenger.emitCalls.some((call) => call.event === 'participant_joined'),
		).toBe(false);

		challenger.emitCalls.length = 0;
		incumbent.fire('disconnect', 'server namespace disconnect');
		await new Promise((r) => setImmediate(r));

		expect(harness.mediasoup.removePeer).toHaveBeenCalledWith(
			'room-1',
			'sock-old',
		);
		expect(
			challenger.emitCalls.some((call) => call.event === 'participant_left'),
		).toBe(false);
		expect(challenger.roomId).toBe('room-1');
	});

	it('same-connection signaling reconnect replaces the stale socket automatically', async () => {
		const harness = createManager();
		const stale = connectFullSocket(harness, {
			id: 'sock-old',
			userId: 'user-1',
		});
		emitJoin(stale, { connectionId: 'stable-device' });
		await new Promise((r) => setImmediate(r));
		stale.emitCalls.length = 0;
		const disconnect = vi.spyOn(stale, 'disconnect');

		const reconnected = connectFullSocket(harness, {
			id: 'sock-current',
			userId: 'user-1',
		});
		const callback = vi.fn();
		emitJoin(
			reconnected,
			{
				connectionId: 'stable-device',
				name: 'Alice Updated',
				avatar: 'updated.png',
				audioEnabled: false,
				videoEnabled: false,
			},
			callback,
		);
		await new Promise((r) => setImmediate(r));

		expect(callback).toHaveBeenCalledWith({
			success: true,
			senderId: reconnected.senderId,
		});
		expect(stale.emitCalls).toContainEqual({
			event: 'participant_connection_replaced',
			data: { reason: 'reconnect' },
		});
		expect(disconnect).toHaveBeenCalledWith(true);
		expect(reconnected.participantOwnershipId).not.toBe(
			stale.participantOwnershipId,
		);
		expect(
			reconnected.emitCalls.some((call) => call.event === 'participant_joined'),
		).toBe(false);
		const registry = harness.manager['registry'];
		expect(registry.getRecorderStageSnapshot('room-1').participants).toEqual([
			{
				participant_id: 'user-1',
				name: 'Alice Updated',
				avatar: 'updated.png',
				audio_enabled: false,
				video_enabled: false,
			},
		]);
	});

	it('keeps previews connected while grace cleanup evicts recorders and closes media', async () => {
		vi.useFakeTimers();
		const harness = createManager();
		const preview = connectFullSocket(harness, {
			id: 'preview-socket',
			scope: 'presence-preview',
			userId: 'preview-1',
		});
		emitJoin(preview, { userId: 'preview-1' });
		await vi.advanceTimersByTimeAsync(0);

		const human = connectFullSocket(harness, {
			id: 'human-socket',
			userId: 'human-1',
		});
		emitJoin(human, { userId: 'human-1' });
		await vi.advanceTimersByTimeAsync(0);

		const recorder = connectFullSocket(harness, {
			id: 'recorder-socket',
			scope: 'recording',
			recordingProofComplete: true,
			userId: 'recorder:recording-1',
			recordingClaims: fromPartial({
				recording_id: 'recording-1',
				recorder_job_id: 'job-1',
			}),
		});
		const disconnectRecorder = vi.spyOn(recorder, 'disconnect');
		recorder.fire('recording:join', { roomId: 'room-1' }, vi.fn());
		await vi.advanceTimersByTimeAsync(0);

		human.fire('disconnect', 'client namespace disconnect');
		await vi.advanceTimersByTimeAsync(60_000);

		expect(disconnectRecorder).toHaveBeenCalledWith(true);
		expect(harness.mediasoup.closeRoom).toHaveBeenCalledWith('room-1');
		expect(harness.io.socketsMap.has(preview.id)).toBe(true);
		expect(harness.io.socketsAdapterRooms.get('room-1:preview')).toContain(
			preview.id,
		);
		harness.manager.stop();
		vi.useRealTimers();
	});

	it('host_control with mute_participant sends host_control_update to the target; non-host gets sfu_error and target gets nothing', async () => {
		const harness = createManager();

		const host = connectFullSocket(harness, {
			id: 'sock-host',
			userId: 'host-1',
			userName: 'Host',
			isHost: true,
			isCohost: false,
		});
		emitJoin(host, { userId: 'host-1', name: 'Host' });
		await new Promise((r) => setImmediate(r));

		const target = connectFullSocket(harness, {
			id: 'sock-target',
			userId: 'target-1',
			userName: 'Target',
			isHost: false,
			isCohost: false,
		});
		emitJoin(target, { userId: 'target-1', name: 'Target' });
		await new Promise((r) => setImmediate(r));

		harness.io.socketsAdapterRooms.set('room-1', new Set([host.id, target.id]));

		target.emitCalls.length = 0;
		host.emitCalls.length = 0;
		const hostCallback = vi.fn();

		host.fire(
			'host_control',
			{
				action: 'mute_participant',
				targetParticipantId: 'target-1',
			},
			hostCallback,
		);
		expect(harness.mediasoup.participantExistsInRoom).toHaveBeenCalledWith(
			'room-1',
			'target-1',
		);

		const targetUpdate = target.emitCalls.find(
			(c) => c.event === 'host_control_update',
		);
		expect(targetUpdate).toBeDefined();
		expect(targetUpdate?.data).toEqual(
			expect.objectContaining({
				action: 'mute_participant',
				targetParticipantId: 'target-1',
				hostId: 'host-1',
			}),
		);
		expect(host.emitCalls.some((c) => c.event === 'sfu_error')).toBe(false);
		expect(hostCallback).toHaveBeenCalledWith({ success: true });

		const nonHost = connectFullSocket(harness, {
			id: 'sock-nonhost',
			userId: 'rando-1',
			userName: 'Rando',
			isHost: false,
			isCohost: false,
		});
		emitJoin(nonHost, { userId: 'rando-1', name: 'Rando' });
		await new Promise((r) => setImmediate(r));

		const anotherTarget = connectFullSocket(harness, {
			id: 'sock-target-2',
			userId: 'target-2',
			userName: 'Target2',
			isHost: false,
			isCohost: false,
		});
		emitJoin(anotherTarget, { userId: 'target-2', name: 'Target2' });
		await new Promise((r) => setImmediate(r));

		nonHost.emitCalls.length = 0;
		anotherTarget.emitCalls.length = 0;
		const nonHostCallback = vi.fn();

		nonHost.fire(
			'host_control',
			{
				action: 'mute_participant',
				targetParticipantId: 'target-2',
			},
			nonHostCallback,
		);

		const nonHostErr = nonHost.emitCalls.find((c) => c.event === 'sfu_error');
		expect(nonHostErr).toBeDefined();
		expect(nonHostErr?.data).toEqual(
			expect.objectContaining({
				error: 'Only host or co-host can control participants',
			}),
		);
		expect(
			anotherTarget.emitCalls.some((c) => c.event === 'host_control_update'),
		).toBe(false);
		expect(nonHostCallback).toHaveBeenCalledWith({
			success: false,
			error: 'Only host or co-host can control participants',
		});
	});

	it('ban disconnects a guest and rejects rejoin while remove permits rejoin', async () => {
		vi.useFakeTimers();
		const harness = createManager();
		const host = connectFullSocket(harness, {
			id: 'ban-host',
			userId: 'host-1',
			isHost: true,
		});
		emitJoin(host, { userId: 'host-1' });
		await vi.advanceTimersByTimeAsync(0);

		const banned = connectFullSocket(harness, {
			id: 'banned-socket',
			userId: 'guest_banned',
			isGuest: true,
		});
		emitJoin(banned, { userId: 'guest_banned', isGuest: true });
		await vi.advanceTimersByTimeAsync(0);
		const banAcknowledgement = vi.fn();
		host.fire(
			'host_control',
			{
				action: 'ban_participant',
				targetParticipantId: 'guest_banned',
			},
			banAcknowledgement,
		);
		expect(banAcknowledgement).toHaveBeenCalledWith({ success: true });
		expect(banned.emitCalls).toContainEqual({
			event: 'host_control_update',
			data: expect.objectContaining({ action: 'ban_participant' }),
		});
		await vi.advanceTimersByTimeAsync(1000);
		expect(harness.io.socketsMap.has(banned.id)).toBe(false);

		const bannedRejoin = connectFullSocket(harness, {
			id: 'banned-rejoin',
			userId: 'guest_banned',
			isGuest: true,
		});
		const bannedCallback = vi.fn();
		emitJoin(
			bannedRejoin,
			{ userId: 'guest_banned', isGuest: true },
			bannedCallback,
		);
		await vi.advanceTimersByTimeAsync(0);
		expect(bannedCallback).toHaveBeenCalledWith({
			success: false,
			error: 'Guest is banned from this room',
		});

		const removed = connectFullSocket(harness, {
			id: 'removed-socket',
			userId: 'guest_removed',
			isGuest: true,
		});
		emitJoin(removed, { userId: 'guest_removed', isGuest: true });
		await vi.advanceTimersByTimeAsync(0);
		const removeAcknowledgement = vi.fn();
		host.fire(
			'host_control',
			{
				action: 'kick_participant',
				targetParticipantId: 'guest_removed',
			},
			removeAcknowledgement,
		);
		expect(removeAcknowledgement).toHaveBeenCalledWith({ success: true });
		await vi.advanceTimersByTimeAsync(1000);

		const removedRejoin = connectFullSocket(harness, {
			id: 'removed-rejoin',
			userId: 'guest_removed',
			isGuest: true,
		});
		const removedCallback = vi.fn();
		emitJoin(
			removedRejoin,
			{ userId: 'guest_removed', isGuest: true },
			removedCallback,
		);
		await vi.advanceTimersByTimeAsync(0);
		expect(removedCallback).toHaveBeenCalledWith(
			expect.objectContaining({ success: true }),
		);

		harness.manager.stop();
	});

	it.each([
		'rejects',
		'hangs',
	] as const)('disconnects a banned guest when E2EE removal signaling %s', async (failure) => {
		vi.useFakeTimers();
		const harness = createManager();
		const relay = harness.manager['e2eeEpochRelay'];
		vi.spyOn(relay, 'requestCommitForRemoval').mockImplementation(() =>
			failure === 'rejects'
				? Promise.reject(new Error('signaling failed'))
				: new Promise<boolean>(() => {}),
		);
		const host = connectFullSocket(harness, {
			id: `host-${failure}`,
			userId: 'host-1',
			isHost: true,
		});
		emitJoin(host, { userId: 'host-1' });
		await vi.advanceTimersByTimeAsync(0);

		const guest = connectFullSocket(harness, {
			id: `guest-${failure}`,
			userId: 'guest_1',
			isGuest: true,
		});
		emitJoin(guest, { userId: 'guest_1', isGuest: true });
		await vi.advanceTimersByTimeAsync(0);
		guest.e2eeRequired = true;

		const acknowledgement = vi.fn();
		host.fire(
			'host_control',
			{
				action: 'ban_participant',
				targetParticipantId: 'guest_1',
			},
			acknowledgement,
		);
		await vi.advanceTimersByTimeAsync(0);
		expect(acknowledgement).toHaveBeenCalledWith({ success: true });

		await vi.advanceTimersByTimeAsync(1000);
		expect(harness.io.socketsMap.has(guest.id)).toBe(false);
		harness.manager.stop();
	});

	it('rejects attempts to ban authenticated participants', async () => {
		const harness = createManager();
		const host = connectFullSocket(harness, {
			id: 'authenticated-ban-host',
			userId: 'host-1',
			isHost: true,
		});
		emitJoin(host, { userId: 'host-1' });
		await new Promise((resolve) => setImmediate(resolve));
		const target = connectFullSocket(harness, {
			id: 'authenticated-ban-target',
			userId: 'user-2',
			isGuest: false,
		});
		emitJoin(target, { userId: 'user-2' });
		await new Promise((resolve) => setImmediate(resolve));

		const acknowledgement = vi.fn();
		host.fire(
			'host_control',
			{
				action: 'ban_participant',
				targetParticipantId: 'user-2',
			},
			acknowledgement,
		);
		await new Promise((resolve) => setImmediate(resolve));

		expect(host.emitCalls).toContainEqual({
			event: 'sfu_error',
			data: expect.objectContaining({ error: 'Only guests can be banned' }),
		});
		expect(harness.io.socketsMap.has(target.id)).toBe(true);
		expect(target.emitCalls).not.toContainEqual({
			event: 'host_control_update',
			data: expect.anything(),
		});
		expect(acknowledgement).toHaveBeenCalledWith({
			success: false,
			error: 'Only guests can be banned',
		});
		harness.manager.stop();
	});

	it('acknowledges and records an absent guest ban', async () => {
		const harness = createManager();
		const host = connectFullSocket(harness, {
			id: 'absent-ban-host',
			userId: 'host-1',
			isHost: true,
		});
		emitJoin(host, { userId: 'host-1' });
		await new Promise((resolve) => setImmediate(resolve));
		const acknowledgement = vi.fn();

		host.fire(
			'host_control',
			{
				action: 'ban_participant',
				targetParticipantId: 'guest_absent',
			},
			acknowledgement,
		);
		await new Promise((resolve) => setImmediate(resolve));

		expect(acknowledgement).toHaveBeenCalledWith({ success: true });
		const guest = connectFullSocket(harness, {
			id: 'absent-banned-rejoin',
			userId: 'guest_absent',
			isGuest: true,
		});
		const joinCallback = vi.fn();
		emitJoin(guest, { userId: 'guest_absent', isGuest: true }, joinCallback);
		await new Promise((resolve) => setImmediate(resolve));
		expect(joinCallback).toHaveBeenCalledWith({
			success: false,
			error: 'Guest is banned from this room',
		});
		harness.manager.stop();
	});

	it('camera layer instructions go only to the current publishing socket', async () => {
		const harness = createManager();
		const publisher = connectFullSocket(harness);
		emitJoin(publisher);
		await new Promise((r) => setImmediate(r));
		const viewer = connectFullSocket(harness, {
			id: 'viewer',
			userId: 'viewer',
		});
		emitJoin(viewer, { userId: 'viewer' });
		await new Promise((r) => setImmediate(r));
		const notify = vi.mocked(harness.mediasoup.onCameraLayerDemand).mock
			.calls[0][0];
		const demand = { producerId: 'camera', version: 2, maxSpatialLayer: 0 };
		notify('room-1', publisher.peerId!, demand);
		expect(
			publisher.emitCalls.filter((x) => x.event === 'producer:camera_layers'),
		).toEqual([{ event: 'producer:camera_layers', data: demand }]);
		expect(
			viewer.emitCalls.some((x) => x.event === 'producer:camera_layers'),
		).toBe(false);
		publisher.emitCalls.length = 0;
		notify('other-room', publisher.peerId!, demand);
		notify('room-1', 'old-peer', demand);
		expect(publisher.emitCalls).toEqual([]);
		harness.manager.stop();
	});

	it('camera demand snapshots require the current publication owner', async () => {
		const harness = createManager();
		const publisher = connectFullSocket(harness);
		emitJoin(publisher);
		await new Promise((r) => setImmediate(r));
		vi.mocked(harness.mediasoup.getCameraLayerDemand).mockReturnValue({
			producerId: 'camera',
			version: 3,
			maxSpatialLayer: 0,
		});
		const callback = vi.fn();
		publisher.fire(
			'producer:get_camera_layers',
			{ producerId: 'camera' },
			callback,
		);
		expect(harness.mediasoup.assertProducerAccess).toHaveBeenCalledWith(
			'camera',
			'room-1',
			publisher.peerId,
		);
		expect(callback).toHaveBeenCalledWith({
			success: true,
			demand: { producerId: 'camera', version: 3, maxSpatialLayer: 0 },
		});
		vi.mocked(harness.mediasoup.assertProducerAccess).mockImplementationOnce(
			() => {
				throw new Error('Producer ownership mismatch');
			},
		);
		const denied = vi.fn();
		publisher.fire(
			'producer:get_camera_layers',
			{ producerId: 'other-camera' },
			denied,
		);
		expect(denied).toHaveBeenCalledWith({
			success: false,
			error: 'Producer ownership mismatch',
		});
		expect(harness.mediasoup.getCameraLayerDemand).toHaveBeenCalledTimes(1);
		harness.manager.stop();
	});

	it('create_producer broadcasts screen producers to existing full-access participants', async () => {
		const harness = createManager();

		const sharer = connectFullSocket(harness, {
			id: 'sock-sharer',
			userId: 'sharer-1',
		});
		emitJoin(sharer, { userId: 'sharer-1', name: 'Sharer' });
		await new Promise((r) => setImmediate(r));

		const viewer = connectFullSocket(harness, {
			id: 'sock-viewer',
			userId: 'viewer-1',
		});
		emitJoin(viewer, { userId: 'viewer-1', name: 'Viewer' });
		await new Promise((r) => setImmediate(r));

		viewer.emitCalls.length = 0;
		const callback = vi.fn();

		sharer.fire(
			'create_producer',
			{
				transportId: 'transport-1',
				rtpParameters: {},
				kind: 'video',
				appData: { type: 'screen' },
			},
			callback,
		);
		await new Promise((r) => setImmediate(r));

		expect(callback).toHaveBeenCalledWith(
			expect.objectContaining({ success: true, isScreen: true }),
		);
		expect(viewer.emitCalls).toContainEqual({
			event: 'producer_created',
			data: expect.objectContaining({
				participantId: 'sharer-1',
				producerId: 'producer-1',
				kind: 'video',
				isScreen: true,
			}),
		});
	});

	it('broadcasts an explicitly validated screen stop in normal flow', async () => {
		const harness = createManager();
		const sharer = connectFullSocket(harness, {
			id: 'sock-sharer',
			userId: 'sharer-1',
		});
		const viewer = connectFullSocket(harness, {
			id: 'sock-viewer',
			userId: 'viewer-1',
		});
		emitJoin(sharer, { userId: 'sharer-1', name: 'Sharer' });
		emitJoin(viewer, { userId: 'viewer-1', name: 'Viewer' });
		await new Promise((resolve) => setImmediate(resolve));
		vi.mocked(harness.mediasoup.assertProducerAccess).mockReturnValue(
			fromPartial({
				producer: { kind: 'video', appData: { type: 'screen' } },
			}),
		);
		viewer.emitCalls.length = 0;
		const callback = vi.fn();

		sharer.fire(
			'screen_share',
			{
				action: 'stop_share',
				shareData: {
					producerId: 'producer-1',
					reason: 'user-click',
				},
			},
			callback,
		);

		expect(callback).toHaveBeenCalledWith({ success: true });
		expect(viewer.emitCalls).toContainEqual({
			event: 'screen_share_stopped',
			data: expect.objectContaining({
				participantId: 'sharer-1',
				producerId: 'producer-1',
				reason: 'user-click',
			}),
		});
	});

	it('reports a producer creation fault without broadcasting and allows retry', async () => {
		const harness = createManager();
		const publisher = connectFullSocket(harness, {
			id: 'publisher-peer',
			userId: 'publisher-1',
		});
		const viewer = connectFullSocket(harness, {
			id: 'viewer-peer',
			userId: 'viewer-1',
		});
		emitJoin(publisher, { userId: 'publisher-1', name: 'Publisher' });
		emitJoin(viewer, { userId: 'viewer-1', name: 'Viewer' });
		await new Promise((resolve) => setImmediate(resolve));
		viewer.emitCalls.length = 0;
		vi.mocked(harness.mediasoup.createProducer).mockRejectedValueOnce(
			new Error('injected producer fault'),
		);
		const data = {
			transportId: 'send-1',
			rtpParameters: {},
			kind: 'video',
			appData: { type: 'camera' },
		};
		const failed = vi.fn();

		publisher.fire('create_producer', data, failed);
		await new Promise((resolve) => setImmediate(resolve));

		expect(failed).toHaveBeenCalledWith({
			success: false,
			error: 'injected producer fault',
		});
		expect(viewer.emitCalls).not.toContainEqual(
			expect.objectContaining({ event: 'producer_created' }),
		);

		const recovered = vi.fn();
		publisher.fire('create_producer', data, recovered);
		await new Promise((resolve) => setImmediate(resolve));

		expect(recovered).toHaveBeenCalledWith(
			expect.objectContaining({ success: true, id: 'producer-1' }),
		);
		expect(viewer.emitCalls).toContainEqual({
			event: 'producer_created',
			data: expect.objectContaining({ producerId: 'producer-1' }),
		});
	});

	it('closes a producer created after its participant connection loses ownership', async () => {
		const harness = createManager();
		const publisher = connectFullSocket(harness, {
			id: 'publisher-old',
			userId: 'publisher-race',
		});
		emitJoin(publisher, {
			userId: 'publisher-race',
			connectionId: 'publisher-device',
		});
		await new Promise((resolve) => setImmediate(resolve));
		let resolveProducer!: (producer: {
			id: string;
			kind: 'video';
			appData: { type: 'camera' };
		}) => void;
		vi.mocked(harness.mediasoup.createProducer).mockReturnValueOnce(
			fromPartial(
				new Promise((resolve) => {
					resolveProducer = resolve;
				}),
			),
		);
		const callback = vi.fn();
		publisher.fire(
			'create_producer',
			{
				transportId: 'send-1',
				rtpParameters: {},
				kind: 'video',
				appData: { type: 'camera' },
			},
			callback,
		);

		const replacement = connectFullSocket(harness, {
			id: 'publisher-new',
			userId: 'publisher-race',
		});
		emitJoin(replacement, {
			userId: 'publisher-race',
			connectionId: 'publisher-device',
		});
		await new Promise((resolve) => setImmediate(resolve));
		resolveProducer({
			id: 'producer-race',
			kind: 'video',
			appData: { type: 'camera' },
		});
		await new Promise((resolve) => setImmediate(resolve));

		expect(harness.mediasoup.closeProducer).toHaveBeenCalledWith(
			'producer-race',
			{ reason: 'cleanup' },
		);
		expect(callback).toHaveBeenCalledWith({
			success: false,
			error: 'Participant connection is no longer active',
		});
		expect(
			replacement.emitCalls.some((call) => call.event === 'producer_created'),
		).toBe(false);
	});

	it('reports a consumer creation fault and allows the same request to retry', async () => {
		const harness = createManager();
		const viewer = connectFullSocket(harness, {
			id: 'viewer-peer',
			userId: 'viewer-1',
		});
		emitJoin(viewer, { userId: 'viewer-1', name: 'Viewer' });
		await new Promise((resolve) => setImmediate(resolve));
		vi.mocked(harness.mediasoup.createConsumer).mockRejectedValueOnce(
			new Error('injected consumer fault'),
		);
		const data = {
			transportId: 'recv-1',
			producerId: 'producer-1',
			rtpCapabilities: {},
		};
		const failed = vi.fn();

		viewer.fire('create_consumer', data, failed);
		await new Promise((resolve) => setImmediate(resolve));

		expect(failed).toHaveBeenCalledWith({
			success: false,
			error: 'injected consumer fault',
		});

		const recovered = vi.fn();
		viewer.fire('create_consumer', data, recovered);
		await new Promise((resolve) => setImmediate(resolve));

		expect(recovered).toHaveBeenCalledWith(
			expect.objectContaining({ success: true, id: 'consumer-1' }),
		);
		expect(harness.mediasoup.createConsumer).toHaveBeenCalledTimes(2);
	});

	it('propagates producer lifecycle closure and targets dependent consumers', async () => {
		const harness = createManager();
		const publisher = connectFullSocket(harness, {
			id: 'publisher-peer',
			userId: 'publisher-1',
		});
		const viewer = connectFullSocket(harness, {
			id: 'viewer-peer',
			userId: 'viewer-1',
		});
		emitJoin(publisher, { userId: 'publisher-1', name: 'Publisher' });
		emitJoin(viewer, { userId: 'viewer-1', name: 'Viewer' });
		await new Promise((resolve) => setImmediate(resolve));
		publisher.emitCalls.length = 0;
		viewer.emitCalls.length = 0;
		const onProducerClosed = vi.mocked(harness.mediasoup.onProducerClosed).mock
			.calls[0][0];

		onProducerClosed({
			roomId: 'room-1',
			peerId: 'publisher-peer',
			participantId: 'publisher-1',
			producerId: 'producer-1',
			kind: 'video',
			isScreen: false,
			removedConsumers: [
				{
					consumerId: 'consumer-1',
					peerId: 'viewer-peer',
					roomId: 'room-1',
				},
			],
		});

		expect(viewer.emitCalls).toContainEqual({
			event: 'producer_closed',
			data: expect.objectContaining({
				participantId: 'publisher-1',
				producerId: 'producer-1',
			}),
		});
		expect(viewer.emitCalls).toContainEqual({
			event: 'consumer_closed',
			data: { consumerId: 'consumer-1' },
		});
		expect(
			publisher.emitCalls.some((call) => call.event === 'consumer_closed'),
		).toBe(false);
	});

	it('broadcasts consumer closure when its owning peer socket is absent', async () => {
		const harness = createManager();
		const participant = connectFullSocket(harness, {
			id: 'connected-peer',
			userId: 'user-1',
		});
		emitJoin(participant);
		await new Promise((resolve) => setImmediate(resolve));
		participant.emitCalls.length = 0;
		const onProducerClosed = vi.mocked(harness.mediasoup.onProducerClosed).mock
			.calls[0][0];

		onProducerClosed({
			roomId: 'room-1',
			peerId: 'publisher-peer',
			participantId: 'publisher-1',
			producerId: 'producer-1',
			kind: 'video',
			isScreen: false,
			removedConsumers: [
				{
					consumerId: 'consumer-1',
					peerId: 'missing-peer',
					roomId: 'room-1',
				},
			],
		});

		expect(participant.emitCalls).toContainEqual({
			event: 'consumer_closed',
			data: { consumerId: 'consumer-1', peerId: 'missing-peer' },
		});
	});

	it('passes explicit producer close metadata through the lifecycle finalizer', async () => {
		const harness = createManager();
		const socket = connectFullSocket(harness, {
			id: 'publisher-peer',
			userId: 'user-1',
		});
		emitJoin(socket);
		await new Promise((resolve) => setImmediate(resolve));
		const callback = vi.fn();

		socket.fire(
			'close_producer',
			{
				producerId: 'producer-1',
				reason: 'track-ended',
				source: 'screen-share',
				details: { message: 'display ended' },
			},
			callback,
		);
		await new Promise((resolve) => setImmediate(resolve));

		expect(harness.mediasoup.closeProducer).toHaveBeenCalledWith('producer-1', {
			reason: 'track-ended',
			source: 'screen-share',
			details: { message: 'display ended' },
		});
		expect(callback).toHaveBeenCalledWith({
			success: true,
			isScreen: false,
			removedConsumers: [],
		});
	});

	it('allows an encrypted WebRTC transport to connect when E2EE is required', async () => {
		const harness = createManager();
		const socket = connectFullSocket(harness, {
			id: 'sock-e2ee',
			userId: 'e2ee-user',
			e2eeRequired: true,
			e2eeReady: true,
		});

		const createCallback = vi.fn();
		socket.fire(
			'create_webrtc_transport',
			{ direction: 'send', encryptionEnabled: true },
			createCallback,
		);
		await new Promise((r) => setImmediate(r));

		expect(createCallback).toHaveBeenCalledWith(
			expect.objectContaining({ success: true, id: 'transport-1' }),
		);

		const connectCallback = vi.fn();
		socket.fire(
			'connect_webrtc_transport',
			{ transportId: 'transport-1', dtlsParameters: {} },
			connectCallback,
		);
		await new Promise((r) => setImmediate(r));

		expect(connectCallback).toHaveBeenCalledWith({ success: true });
		expect(harness.mediasoup.connectWebRtcTransport).toHaveBeenCalledWith(
			'transport-1',
			{},
			'room-1',
			'e2ee-user',
			undefined,
		);
	});

	it('authenticates and passes ownership to consumer mutations', async () => {
		const harness = createManager();
		const socket = connectFullSocket(harness, {
			userId: 'viewer-1',
			roomId: 'room-1',
		});
		const callback = vi.fn();

		socket.fire(
			'consumer:update_preferences',
			{ consumerId: 'consumer-1', visible: true, width: 640, height: 360 },
			callback,
		);
		await new Promise((r) => setImmediate(r));

		expect(harness.authManager.ensureMediaConsumerAccess).toHaveBeenCalledWith(
			socket,
		);
		expect(harness.mediasoup.updateConsumerPreferences).toHaveBeenCalledWith({
			consumerId: 'consumer-1',
			roomId: 'room-1',
			peerId: 'viewer-1',
			visible: true,
			width: 640,
			height: 360,
		});
		expect(callback).toHaveBeenCalledWith({
			success: true,
			paused: false,
			visible: true,
		});

		const closeCallback = vi.fn();
		socket.fire('close_consumer', { consumerId: 'consumer-1' }, closeCallback);
		await new Promise((r) => setImmediate(r));
		expect(harness.mediasoup.closeConsumer).toHaveBeenCalledWith(
			'consumer-1',
			'room-1',
			'viewer-1',
		);
		expect(closeCallback).toHaveBeenCalledWith({ success: true });
	});

	it('treats a keyframe request for an already-closed consumer as a no-op', async () => {
		const harness = createManager();
		const socket = connectFullSocket(harness, {
			userId: 'viewer-1',
			roomId: 'room-1',
		});
		harness.mediasoup.requestConsumerKeyFrame.mockResolvedValueOnce(false);
		const callback = vi.fn();

		socket.fire(
			'request_consumer_keyframe',
			{ consumerId: 'stale-consumer' },
			callback,
		);
		await new Promise((resolve) => setImmediate(resolve));

		expect(callback).toHaveBeenCalledWith({
			success: true,
			requested: false,
		});
		expect(harness.mediasoup.requestConsumerKeyFrame).toHaveBeenCalledWith(
			'stale-consumer',
			'room-1',
			'viewer-1',
		);
	});

	it('rejects an untracked WebRTC transport connect when E2EE is required', async () => {
		const harness = createManager();
		const socket = connectFullSocket(harness, {
			id: 'sock-e2ee-plain',
			userId: 'e2ee-plain-user',
			e2eeRequired: true,
			e2eeReady: true,
		});
		const callback = vi.fn();

		socket.fire(
			'connect_webrtc_transport',
			{ transportId: 'transport-plain', dtlsParameters: {} },
			callback,
		);
		await new Promise((r) => setImmediate(r));

		expect(callback).toHaveBeenCalledWith({
			success: false,
			error: 'Plain transport is not allowed when E2EE is required',
		});
		expect(harness.mediasoup.connectWebRtcTransport).not.toHaveBeenCalled();
	});

	it.each([
		{
			kind: 'plain text',
			message: '🙂'.repeat(8192),
			oversized: '🙂'.repeat(8192) + 'x',
		},
		{
			kind: 'encrypted text',
			message: 'e2ee:' + Buffer.alloc(32796).toString('base64'),
			oversized: 'e2ee:' + Buffer.alloc(32797).toString('base64'),
		},
	])(
		'chat:send delivers complete $kind at the limit and rejects larger messages',
		async ({ message, oversized }) => {
			const harness = createManager();

			const sender = connectFullSocket(harness, {
				id: 'sock-sender',
				userId: 'sender-1',
				userName: 'Sender',
			});
			emitJoin(sender, { userId: 'sender-1', name: 'Sender' });
			await new Promise((r) => setImmediate(r));

			const receiver = connectFullSocket(harness, {
				id: 'sock-receiver',
				userId: 'receiver-1',
				userName: 'Receiver',
			});
			emitJoin(receiver, { userId: 'receiver-1', name: 'Receiver' });
			await new Promise((r) => setImmediate(r));

			sender.emitCalls.length = 0;
			receiver.emitCalls.length = 0;
			const callback = vi.fn();

			const rejected = vi.fn();
			sender.fire('chat:send', { message: oversized }, rejected);
			expect(rejected).toHaveBeenCalledWith({
				success: false,
				error: 'This message is too long. Shorten it and try again.',
			});
			expect(receiver.emitCalls.some((c) => c.event === 'chat:message')).toBe(false);
			expect(sender.emitCalls.some((c) => c.event === 'chat:message')).toBe(false);

			sender.fire('chat:send', { message }, callback);

			const receiverMsg = receiver.emitCalls.find(
				(c) => c.event === 'chat:message',
			);
			expect(receiverMsg).toBeDefined();
			expect(receiverMsg?.data).toEqual(
				expect.objectContaining({
					roomId: 'room-1',
					message,
					fromUser: 'sender-1',
					fromName: 'Sender',
					timestamp: expect.any(String),
				}),
			);
			expect(callback).toHaveBeenCalledWith({
				success: true,
				timestamp: receiverMsg?.data.timestamp,
				messageId: expect.any(String),
			});

			const senderChatMessages = sender.emitCalls.filter(
				(c) => c.event === 'chat:message',
			);
			expect(senderChatMessages.length).toBe(1);
			expect(senderChatMessages[0]?.data).toEqual(
				expect.objectContaining({
					fromUser: 'sender-1',
					message,
				}),
			);
		},
	);

	it('chat:send with hostOnlyChat enabled and a non-host sender returns sfu_error HOST_ONLY_CHAT and broadcasts no chat:message', async () => {
		const harness = createManager();

		const host = connectFullSocket(harness, {
			id: 'sock-host-chat',
			userId: 'host-chat-1',
			userName: 'HostChat',
			isHost: true,
			isCohost: false,
		});
		emitJoin(host, { userId: 'host-chat-1', name: 'HostChat' });
		await new Promise((r) => setImmediate(r));

		host.fire('chat:toggle_restriction', { enabled: true });
		expect(
			host.emitCalls.some((c) => c.event === 'chat:restriction_updated'),
		).toBe(true);

		const nonHost = connectFullSocket(harness, {
			id: 'sock-nonhost',
			userId: 'non-host-1',
			userName: 'NonHost',
			isHost: false,
			isCohost: false,
		});
		emitJoin(nonHost, { userId: 'non-host-1', name: 'NonHost' });
		await new Promise((r) => setImmediate(r));

		nonHost.emitCalls.length = 0;
		host.emitCalls.length = 0;
		nonHost.fire('chat:send', { message: 'should be blocked' });

		const err = nonHost.emitCalls.find((c) => c.event === 'sfu_error');
		expect(err).toBeDefined();
		expect(err?.data).toEqual(
			expect.objectContaining({
				error: 'Only hosts and co-hosts can send messages right now.',
				code: 'HOST_ONLY_CHAT',
			}),
		);
		expect(host.emitCalls.some((c) => c.event === 'chat:message')).toBe(false);
		expect(nonHost.emitCalls.some((c) => c.event === 'chat:message')).toBe(
			false,
		);
	});

	it('join_room with a server-signed host_only_chat claim enforces the restriction without any host toggle', async () => {
		const harness = createManager();

		const guest = connectFullSocket(harness, {
			id: 'sock-guest-policy',
			userId: 'guest-policy-1',
			userName: 'PolicyGuest',
			isHost: false,
			isCohost: false,
			hostOnlyChat: true,
		});
		emitJoin(guest, { userId: 'guest-policy-1', name: 'PolicyGuest' });
		await new Promise((r) => setImmediate(r));

		expect(guest.emitCalls).toContainEqual({
			event: 'chat:restriction_updated',
			data: { enabled: true },
		});

		guest.emitCalls.length = 0;
		const sendCallback = vi.fn();
		guest.fire(
			'chat:send',
			{ message: 'should be blocked by room policy' },
			sendCallback,
		);

		expect(sendCallback).toHaveBeenCalledWith(
			expect.objectContaining({ success: false }),
		);
		const err = guest.emitCalls.find((c) => c.event === 'sfu_error');
		expect(err?.data).toEqual(
			expect.objectContaining({ code: 'HOST_ONLY_CHAT' }),
		);
	});

	it('a stale false host_only_chat claim never clears a live host-only restriction', async () => {
		const harness = createManager();

		const host = connectFullSocket(harness, {
			id: 'sock-host-stale',
			userId: 'host-stale-1',
			userName: 'HostStale',
			isHost: true,
			isCohost: false,
		});
		emitJoin(host, { userId: 'host-stale-1', name: 'HostStale' });
		await new Promise((r) => setImmediate(r));

		host.fire('chat:toggle_restriction', { enabled: true });
		await new Promise((r) => setImmediate(r));

		const lateGuest = connectFullSocket(harness, {
			id: 'sock-guest-stale',
			userId: 'guest-stale-1',
			userName: 'StaleGuest',
			isHost: false,
			isCohost: false,
			hostOnlyChat: false,
		});
		emitJoin(lateGuest, { userId: 'guest-stale-1', name: 'StaleGuest' });
		await new Promise((r) => setImmediate(r));

		expect(lateGuest.emitCalls).toContainEqual({
			event: 'chat:restriction_updated',
			data: { enabled: true },
		});

		lateGuest.emitCalls.length = 0;
		lateGuest.fire('chat:send', { message: 'still blocked' });
		const err = lateGuest.emitCalls.find((c) => c.event === 'sfu_error');
		expect(err?.data).toEqual(
			expect.objectContaining({ code: 'HOST_ONLY_CHAT' }),
		);
	});

	it('late joiners without a policy claim are synced to a live host-only restriction', async () => {
		const harness = createManager();

		const host = connectFullSocket(harness, {
			id: 'sock-host-sync',
			userId: 'host-sync-1',
			userName: 'HostSync',
			isHost: true,
			isCohost: false,
		});
		emitJoin(host, { userId: 'host-sync-1', name: 'HostSync' });
		await new Promise((r) => setImmediate(r));

		host.fire('chat:toggle_restriction', { enabled: true });
		await new Promise((r) => setImmediate(r));

		const lateGuest = connectFullSocket(harness, {
			id: 'sock-guest-sync',
			userId: 'guest-sync-1',
			userName: 'SyncGuest',
			isHost: false,
			isCohost: false,
		});
		emitJoin(lateGuest, { userId: 'guest-sync-1', name: 'SyncGuest' });
		await new Promise((r) => setImmediate(r));

		expect(lateGuest.emitCalls).toContainEqual({
			event: 'chat:restriction_updated',
			data: { enabled: true },
		});
	});

	it('uses the stored message for quotes', async () => {
		const harness = createManager();
		const alice = connectFullSocket(harness, { id: 'alice-socket', userId: 'alice', userName: 'Alice' });
		const bob = connectFullSocket(harness, { id: 'bob-socket', userId: 'bob', userName: 'Bob' });
		emitJoin(alice, { userId: 'alice', name: 'Alice' });
		await new Promise((resolve) => setImmediate(resolve));
		emitJoin(bob, { userId: 'bob', name: 'Bob' });
		await new Promise((resolve) => setImmediate(resolve));

		const sent = vi.fn();
		alice.fire('chat:send', { message: 'Meet at noon?' }, sent);
		const messageId = sent.mock.calls[0]?.[0].messageId;
		const replied = vi.fn();
		bob.fire('chat:send', {
			message: 'Sounds good',
			replyToId: messageId,
			replyTo: { message: 'Forged quote', fromName: 'Mallory' },
		}, replied);
		expect(replied).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
		expect(alice.emitCalls.filter(({ event }) => event === 'chat:message').at(-1)?.data).toMatchObject({
			fromName: 'Bob',
			message: 'Sounds good',
			replyTo: { messageId, fromName: 'Alice', message: 'Meet at noon?' },
		});

	});

	it('enforces the chat history cutoff for replies and permits replies to the pin', async () => {
		const harness = createManager();
		const host = connectFullSocket(harness, {
			id: 'cutoff-host-socket', userId: 'cutoff-host', userName: 'Host', isHost: true,
		});
		emitJoin(host, { userId: 'cutoff-host', name: 'Host' });
		await new Promise((resolve) => setImmediate(resolve));
		const sent = vi.fn();
		host.fire('chat:send', { message: 'Earlier message' }, sent);
		const messageId = sent.mock.calls[0]?.[0].messageId;

		const late = connectFullSocket(harness, {
			id: 'cutoff-late-socket', userId: 'cutoff-late', userName: 'Late',
		});
		emitJoin(late, { userId: 'cutoff-late', name: 'Late' });
		await new Promise((resolve) => setImmediate(resolve));
		const denied = vi.fn();
		late.fire('chat:send', { message: 'Reply', replyToId: messageId }, denied);
		expect(denied).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
		expect(host.emitCalls.filter(({ event }) => event === 'chat:message')).toHaveLength(1);

		const edit = { messageId, message: 'Corrected' };
		const rejected = vi.fn();
		late.fire('chat:edit', edit, rejected);
		expect(rejected).toHaveBeenCalledWith(
			expect.objectContaining({ success: false }),
		);
		host.fire('chat:edit', edit, vi.fn());
		expect(host.emitCalls).toContainEqual(
			expect.objectContaining({
				event: 'chat:edited',
				data: expect.objectContaining(edit),
			}),
		);
		expect(late.emitCalls.some(({ event }) => event === 'chat:edited')).toBe(
			false,
		);
		expect(
			host.emitCalls.filter(({ event }) => event === 'chat:message'),
		).toHaveLength(1);

		host.fire('chat:pin', { messageId, action: 'pin' }, vi.fn());
		host.fire('chat:edit', { messageId, message: 'Updated pin' }, vi.fn());
		expect(
			late.emitCalls.filter(({ event }) => event === 'chat:pin_updated').at(-1)
				?.data,
		).toMatchObject({
			pinned: { messageId, message: 'Updated pin', edited: true },
		});
		const allowed = vi.fn();
		late.fire('chat:send', { message: 'Reply to the pin', replyToId: messageId }, allowed);
		expect(allowed).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
		expect(host.emitCalls.filter(({ event }) => event === 'chat:message').at(-1)?.data)
			.toMatchObject({ replyTo: { messageId, message: 'Updated pin' } });
	});

	it('broadcasts one reaction per participant and emoji and only removes the actor’s reaction', async () => {
		const harness = createManager();
		const alice = connectFullSocket(harness, { id: 'alice-socket', userId: 'alice', userName: 'Alice' });
		const bob = connectFullSocket(harness, { id: 'bob-socket', userId: 'bob', userName: 'Bob' });
		emitJoin(alice, { userId: 'alice', name: 'Alice' });
		await new Promise((resolve) => setImmediate(resolve));
		emitJoin(bob, { userId: 'bob', name: 'Bob' });
		await new Promise((resolve) => setImmediate(resolve));

		const sent = vi.fn();
		alice.fire('chat:send', { message: 'Hello' }, sent);
		const messageId = sent.mock.calls[0]?.[0].messageId;
		const add = { messageId, emoji: '👍', active: true };
		const lastUpdate = (socket: MockSocket) =>
			socket.emitCalls.filter(({ event }) => event === 'chat:reactions_updated').at(-1)?.data;

		alice.fire('chat:react', add, vi.fn());
		alice.fire('chat:react', add, vi.fn());
		bob.fire('chat:react', add, vi.fn());
		expect(lastUpdate(alice)).toEqual({
			messageId,
			reactions: [{ emoji: '👍', userIds: ['alice', 'bob'] }],
		});

		alice.fire('chat:react', { ...add, active: false, userId: 'bob' }, vi.fn());
		expect(lastUpdate(bob)).toEqual({
			messageId,
			reactions: [{ emoji: '👍', userIds: ['bob'] }],
		});
		bob.fire('chat:react', { ...add, active: false }, vi.fn());
		expect(lastUpdate(alice)).toEqual({ messageId, reactions: [] });

	});

	it('accepts searchable emoji sequences and rejects plain text reactions', async () => {
		const harness = createManager();
		const alice = connectFullSocket(harness);
		emitJoin(alice);
		await new Promise((resolve) => setImmediate(resolve));

		const sent = vi.fn();
		alice.fire('chat:send', { message: 'Hello' }, sent);
		const messageId = sent.mock.calls[0]?.[0].messageId;
		for (const emoji of ['🚀', '👩🏽‍💻', '🇮🇳', '1️⃣']) {
			const callback = vi.fn();
			alice.fire('chat:react', { messageId, emoji, active: true }, callback);
			expect(callback).toHaveBeenCalledWith({ success: true });
		}
		for (const emoji of ['hello', '🚀🚀', '🚀\n']) {
			const callback = vi.fn();
			alice.fire('chat:react', { messageId, emoji, active: true }, callback);
			expect(callback).toHaveBeenCalledWith({ success: false, error: 'Invalid chat reaction' });
		}
	});

	it('chat:pin broadcasts pin and explicit unpin actions', async () => {
		const harness = createManager();

		const host = connectFullSocket(harness, {
			id: 'sock-pin-host',
			userId: 'pin-host-1',
			userName: 'PinHost',
			isHost: true,
			isCohost: false,
		});
		emitJoin(host, { userId: 'pin-host-1', name: 'PinHost' });
		await new Promise((r) => setImmediate(r));

		const participant = connectFullSocket(harness, {
			id: 'sock-pin-user',
			userId: 'pin-user-1',
			userName: 'PinUser',
		});
		emitJoin(participant, { userId: 'pin-user-1', name: 'PinUser' });
		await new Promise((r) => setImmediate(r));

		const sendCallback = vi.fn();
		host.fire('chat:send', { message: 'pin me' }, sendCallback);
		const messageId = sendCallback.mock.calls[0]?.[0].messageId;
		expect(messageId).toBeTruthy();

		host.emitCalls.length = 0;
		participant.emitCalls.length = 0;

		const pinCallback = vi.fn();
		host.fire('chat:pin', { messageId, action: 'pin' }, pinCallback);

		expect(pinCallback).toHaveBeenCalledWith({ success: true });
		const pinnedUpdate = participant.emitCalls.find(
			(c) => c.event === 'chat:pin_updated',
		);
		expect(pinnedUpdate).toBeDefined();
		expect(pinnedUpdate?.data).toEqual({
			pinned: {
				messageId,
				message: 'pin me',
				fromUser: 'pin-host-1',
				fromName: 'PinHost',
				timestamp: expect.any(String),
			},
		});

		participant.emitCalls.length = 0;
		host.fire(
			'chat:pin',
			{ messageId, action: 'pin', encryptedMessage: 'e2ee:refreshed' },
			pinCallback,
		);
		expect(participant.emitCalls.at(-1)?.data).toEqual({
			pinned: expect.objectContaining({
				messageId,
				message: 'e2ee:refreshed',
			}),
		});
		participant.emitCalls.length = 0;
		const secondSendCallback = vi.fn();
		host.fire('chat:send', { message: 'pin me too' }, secondSendCallback);
		const secondMessageId = secondSendCallback.mock.calls[0]?.[0].messageId;
		host.fire(
			'chat:pin',
			{ messageId: secondMessageId, action: 'pin' },
			pinCallback,
		);
		const secondPinnedUpdate = participant.emitCalls.filter(
			(c) => c.event === 'chat:pin_updated',
		);
		host.fire('chat:pin', { messageId, action: 'unpin' }, pinCallback);
		expect(
			participant.emitCalls.filter((c) => c.event === 'chat:pin_updated'),
		).toEqual(secondPinnedUpdate);
		host.fire(
			'chat:pin',
			{ messageId: secondMessageId, action: 'unpin' },
			pinCallback,
		);
		expect(
			participant.emitCalls.filter((c) => c.event === 'chat:pin_updated').at(-1)
				?.data,
		).toEqual({ pinned: null });
	});

	it('chat:pin rejects non-host participants and unknown message ids', async () => {
		const harness = createManager();

		const host = connectFullSocket(harness, {
			id: 'sock-pin-host2',
			userId: 'pin-host-2',
			userName: 'PinHost2',
			isHost: true,
			isCohost: false,
		});
		emitJoin(host, { userId: 'pin-host-2', name: 'PinHost2' });
		await new Promise((r) => setImmediate(r));

		const participant = connectFullSocket(harness, {
			id: 'sock-pin-user2',
			userId: 'pin-user-2',
			userName: 'PinUser2',
		});
		emitJoin(participant, { userId: 'pin-user-2', name: 'PinUser2' });
		await new Promise((r) => setImmediate(r));

		participant.emitCalls.length = 0;
		const deniedCallback = vi.fn();
		participant.fire(
			'chat:pin',
			{ messageId: 'any-id', action: 'pin' },
			deniedCallback,
		);
		expect(deniedCallback).toHaveBeenCalledWith({
			success: false,
			error: 'Only hosts and co-hosts can pin messages',
		});
		expect(
			participant.emitCalls.some((c) => c.event === 'chat:pin_updated'),
		).toBe(false);

		host.emitCalls.length = 0;
		const unknownCallback = vi.fn();
		host.fire(
			'chat:pin',
			{ messageId: 'missing-id', action: 'pin' },
			unknownCallback,
		);
		expect(unknownCallback).toHaveBeenCalledWith({
			success: false,
			error: 'Message is no longer available to pin',
		});
		expect(host.emitCalls.some((c) => c.event === 'chat:pin_updated')).toBe(
			false,
		);
	});

	it('rejects chat restriction and pin mutations from a replaced host connection', async () => {
		const harness = createManager();
		const staleHost = connectFullSocket(harness, {
			id: 'stale-chat-host',
			userId: 'chat-host',
			userName: 'Chat Host',
			isHost: true,
		});
		emitJoin(staleHost, {
			userId: 'chat-host',
			connectionId: 'chat-device',
		});
		await new Promise((resolve) => setImmediate(resolve));
		const sendCallback = vi.fn();
		staleHost.fire('chat:send', { message: 'owned message' }, sendCallback);
		const messageId = sendCallback.mock.calls[0]?.[0].messageId;

		const currentHost = connectFullSocket(harness, {
			id: 'current-chat-host',
			userId: 'chat-host',
			userName: 'Chat Host',
			isHost: true,
		});
		emitJoin(currentHost, {
			userId: 'chat-host',
			connectionId: 'chat-device',
		});
		await new Promise((resolve) => setImmediate(resolve));
		currentHost.emitCalls.length = 0;

		staleHost.fire('chat:toggle_restriction', { enabled: true });
		const pinCallback = vi.fn();
		staleHost.fire('chat:pin', { messageId, action: 'pin' }, pinCallback);

		expect(currentHost.emitCalls).not.toContainEqual(
			expect.objectContaining({ event: 'chat:restriction_updated' }),
		);
		expect(currentHost.emitCalls).not.toContainEqual(
			expect.objectContaining({ event: 'chat:pin_updated' }),
		);
		expect(pinCallback).toHaveBeenCalledWith({
			success: false,
			error: 'Participant connection is no longer active',
		});
	});

	it('late joiners receive existing_pinned_message for a currently pinned chat message', async () => {
		const harness = createManager();

		const host = connectFullSocket(harness, {
			id: 'sock-pin-host3',
			userId: 'pin-host-3',
			userName: 'PinHost3',
			isHost: true,
			isCohost: false,
		});
		emitJoin(host, { userId: 'pin-host-3', name: 'PinHost3' });
		await new Promise((r) => setImmediate(r));

		const sendCallback = vi.fn();
		host.fire('chat:send', { message: 'pinned greeting' }, sendCallback);
		const messageId = sendCallback.mock.calls[0]?.[0].messageId;
		host.fire('chat:pin', { messageId, action: 'pin' }, () => {});
		host.fire('chat:react', { messageId, emoji: '👍', active: true }, () => {});

		const lateJoiner = connectFullSocket(harness, {
			id: 'sock-pin-late',
			userId: 'pin-late-1',
			userName: 'Late',
		});
		emitJoin(lateJoiner, { userId: 'pin-late-1', name: 'Late' });
		await new Promise((r) => setImmediate(r));

		expect(lateJoiner.emitCalls).toContainEqual({
			event: 'chat:snapshot',
			data: {
				messages: [],
				reactions: [{ messageId, reactions: [{ emoji: '👍', userIds: ['pin-host-3'] }] }],
				pinnedId: messageId,
				pinnedRetained: true,
				hostOnlyChat: false,
			},
		});
		const existing = lateJoiner.emitCalls.find(
			(c) => c.event === 'existing_pinned_message',
		);
		expect(existing).toBeDefined();
		expect(existing?.data).toEqual({
			pinned: {
				messageId,
				message: 'pinned greeting',
				fromUser: 'pin-host-3',
				fromName: 'PinHost3',
				timestamp: expect.any(String),
			},
		});
	});

	it('raise_hand round-trip: raised:true stores timestamp and broadcasts, raised:false clears the entry and broadcasts with raised:false', async () => {
		const harness = createManager();
		const socket = connectFullSocket(harness, {
			id: 'sock-rh',
			userId: 'rh-1',
		});
		emitJoin(socket, { userId: 'rh-1' });
		await new Promise((r) => setImmediate(r));
		socket.emitCalls.length = 0;

		socket.fire('raise_hand', { raised: true }, () => {});

		const raised = socket.emitCalls.find((c) => c.event === 'hand_raised');
		expect(raised).toBeDefined();
		expect(raised?.data).toEqual(
			expect.objectContaining({ participantId: 'rh-1', raised: true }),
		);

		socket.emitCalls.length = 0;
		socket.fire('raise_hand', { raised: false }, () => {});

		const lowered = socket.emitCalls.find((c) => c.event === 'hand_raised');
		expect(lowered).toBeDefined();
		expect(lowered?.data).toEqual(
			expect.objectContaining({ participantId: 'rh-1', raised: false }),
		);
	});

	describe('idle expiry sweep', () => {
		it('permits only token refresh packets while the token is expired', () => {
			const harness = createManager();
			const socket = connectFullSocket(harness, { id: 'expired-middleware' });
			harness.authManager.isTokenExpired.mockReturnValue(true);
			const refreshNext = vi.fn();
			const joinNext = vi.fn();

			socket.packetMiddleware?.(
				['auth:update_token', { token: 'fresh' }],
				refreshNext,
			);
			socket.packetMiddleware?.(['join_room', {}], joinNext);

			expect(refreshNext).toHaveBeenCalledOnce();
			expect(joinNext).not.toHaveBeenCalled();
			expect(harness.authManager.triggerTokenExpiry).toHaveBeenCalledWith(
				socket,
				'middleware_guard',
			);
			harness.manager.stop();
		});

		it('disconnects sockets whose token has expired, leaves non-expired ones alone', () => {
			const harness = createManager();
			const expired = connectFullSocket(harness, { id: 'sock-exp' });
			const fresh = connectFullSocket(harness, { id: 'sock-fresh' });

			const expiredSocket = expired;
			const freshSocket = fresh;
			expiredSocket['tokenExpiresAt'] = Date.now() - 1000;
			freshSocket['tokenExpiresAt'] = Date.now() + 60_000;

			const manager = harness.manager;
			manager['sweepExpiredSockets']();

			expect(harness.authManager.triggerTokenExpiry).toHaveBeenCalledWith(
				expired,
				'idle_sweep',
			);
			expect(harness.authManager.triggerTokenExpiry).not.toHaveBeenCalledWith(
				fresh,
				expect.anything(),
			);
		});
	});
});

describe('receiver readiness acknowledgement', () => {
	it('authenticates and forwards the socket room and peer', async () => {
		const harness = createManager();
		const socket = connectFullSocket(harness, {
			userId: 'viewer-1',
			roomId: 'room-1',
		});
		const callback = vi.fn();
		socket.fire('resume_consumer', { consumerId: 'fresh' }, callback);
		await new Promise((resolve) => setImmediate(resolve));
		expect(harness.authManager.ensureMediaConsumerAccess).toHaveBeenCalledWith(
			socket,
		);
		expect(harness.mediasoup.resumeConsumer).toHaveBeenCalledExactlyOnceWith(
			'fresh',
			'room-1',
			'viewer-1',
		);
		expect(callback).toHaveBeenCalledWith({ success: true, resumed: true });
	});
	it('rejects acknowledgement before the required encryption handshake', async () => {
		const harness = createManager();
		const socket = connectFullSocket(harness, {
			e2eeRequired: true,
			e2eeReady: false,
		});
		const callback = vi.fn();
		socket.fire('resume_consumer', { consumerId: 'fresh' }, callback);
		await new Promise((resolve) => setImmediate(resolve));
		expect(harness.mediasoup.resumeConsumer).not.toHaveBeenCalled();
		expect(callback).toHaveBeenCalledWith({
			success: false,
			error: 'E2EE join handshake not completed',
		});
	});
});
