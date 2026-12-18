import { createServer, type Server } from 'node:http';
import { fromPartial } from '@total-typescript/shoehorn';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type WebSocket, WebSocketServer } from 'ws';
import {
	SttCapacityError,
	SttClient,
	type SttTranscriptEvent,
} from './SttClient';

interface ClientEvent {
	type?: string;
	audio?: string;
	session?: {
		type?: string;
		audio?: {
			input?: {
				format?: { type?: string; rate?: number };
				transcription?: {
					names?: string[];
					vocabulary_version?: string;
					title?: string;
				};
			};
		};
	};
}

describe('SttClient Realtime protocol', () => {
	let server: Server | undefined;
	let websocketServer: WebSocketServer | undefined;
	let client: SttClient | undefined;

	afterEach(async () => {
		client?.destroy();
		vi.useRealTimers();
		vi.restoreAllMocks();
		await new Promise<void>(
			(resolve) => websocketServer?.close(() => resolve()) ?? resolve(),
		);
		await new Promise<void>(
			(resolve) => server?.close(() => resolve()) ?? resolve(),
		);
	});

	it('ignores malformed server packets and maps committed item events to Meet transcripts', async () => {
		server = createServer((_request, response) => {
			response.writeHead(200, { 'Content-Type': 'application/json' });
			response.end('{"status":"ok"}');
		});
		websocketServer = new WebSocketServer({ server, path: '/v1/realtime' });
		await new Promise<void>((resolve) =>
			server!.listen(0, '127.0.0.1', resolve),
		);
		const address = server.address();
		if (!address || typeof address === 'string')
			throw new Error('Missing test server address');

		const clientEvents: ClientEvent[] = [];
		websocketServer.on('connection', (socket) => {
			for (const malformed of ['null', '[]', '{"type":7}'])
				socket.send(malformed);
			socket.send(
				JSON.stringify({
					type: 'session.created',
					event_id: 'event-created',
					session: { id: 'sess-1', type: 'transcription' },
				}),
			);
			socket.on('message', (raw) => {
				const event = fromPartial<ClientEvent>(JSON.parse(raw.toString()));
				clientEvents.push(event);
				if (event.type === 'session.update') {
					socket.send(
						JSON.stringify({
							type: 'session.updated',
							event_id: 'event-updated',
							session: { id: 'sess-1', type: 'transcription' },
						}),
					);
				}
				if (event.type === 'input_audio_buffer.commit') {
					socket.send(
						JSON.stringify({
							type: 'input_audio_buffer.committed',
							event_id: 'event-committed',
							item_id: 'item-1',
							previous_item_id: null,
						}),
					);
					socket.send(
						JSON.stringify({
							type: 'conversation.item.input_audio_transcription.delta',
							event_id: 'event-delta',
							item_id: 'item-1',
							content_index: 0,
							delta: 'hello',
						}),
					);
					socket.send(
						JSON.stringify({
							type: 'conversation.item.input_audio_transcription.completed',
							event_id: 'event-completed',
							item_id: 'item-1',
							content_index: 0,
							transcript: 'hello world',
							usage: { type: 'duration', seconds: 0.1 },
						}),
					);
				}
			});
		});

		client = new SttClient(`http://127.0.0.1:${address.port}`);
		const transcripts: SttTranscriptEvent[] = [];
		let names = ['Siobhan'];
		const stream = await client.createStream(
			{
				sessionId: 'meet-session-1',
				sampleRate: 24000,
				language: 'en-US',
				getNames: () => names,
				getSpeechContext: () => ({
					vocabulary_version: 'frappe-v1',
					title: 'Atlas review',
				}),
			},
			(event) => transcripts.push(event),
		);
		const unexpectedClose = vi.fn();
		stream.onUnexpectedClose(unexpectedClose);

		expect(stream.sendAudio(Buffer.from([0, 0, 1, 0]))).toBe(true);
		names = ['Zubair'];
		stream.sendAudio(Buffer.from([0, 0]));
		stream.markFinal(100);
		stream.sendAudio(Buffer.from([0, 0]));
		await stream.close();

		const update = clientEvents.find(
			(event) => event.type === 'session.update',
		);
		const append = clientEvents.find(
			(event) => event.type === 'input_audio_buffer.append',
		);
		expect(update).toMatchObject({
			session: {
				type: 'transcription',
				audio: { input: { format: { type: 'audio/pcm', rate: 24000 } } },
			},
		});
		expect(update?.session?.audio?.input?.transcription?.names).toEqual([
			'Siobhan',
		]);
		expect(
			clientEvents.flatMap((event) =>
				event.type === 'session.update'
					? [event.session?.audio?.input?.transcription?.names]
					: [],
			),
		).toEqual([['Siobhan'], ['Zubair']]);
		expect(
			clientEvents
				.values()
				.filter((event) => event.type === 'session.update')
				.map((event) => event.session?.audio?.input?.transcription?.title)
				.toArray(),
		).toEqual(['Atlas review', 'Atlas review']);
		expect(append).toMatchObject({
			audio: Buffer.from([0, 0, 1, 0]).toString('base64'),
		});
		expect(transcripts).toEqual([
			{ text: 'hello', isFinal: false, durationMs: 100, sequence: 1 },
			{ text: 'hello world', isFinal: true, durationMs: 100, sequence: 2 },
		]);
		expect(unexpectedClose).not.toHaveBeenCalled();
	});

	it.each([
		{ transcript: '', expected: '' },
		{ transcript: undefined, expected: 'tentative guess' },
	])('uses the final transcript when it is $transcript', async ({
		transcript,
		expected,
	}) => {
		server = createServer((_request, response) => response.end('ok'));
		websocketServer = new WebSocketServer({ server, path: '/v1/realtime' });
		await new Promise<void>((resolve) =>
			server!.listen(0, '127.0.0.1', resolve),
		);
		const address = server.address();
		if (!address || typeof address === 'string')
			throw new Error('Missing test server address');

		websocketServer.on('connection', (socket) => {
			socket.send(JSON.stringify({ type: 'session.created' }));
			socket.on('message', (raw) => {
				const event = fromPartial<ClientEvent>(JSON.parse(raw.toString()));
				if (event.type === 'session.update')
					socket.send(JSON.stringify({ type: 'session.updated' }));
				if (event.type !== 'input_audio_buffer.commit') return;
				socket.send(
					JSON.stringify({
						type: 'input_audio_buffer.committed',
						item_id: 'item-1',
					}),
				);
				socket.send(
					JSON.stringify({
						type: 'conversation.item.input_audio_transcription.delta',
						item_id: 'item-1',
						delta: 'tentative guess',
					}),
				);
				socket.send(
					JSON.stringify({
						type: 'conversation.item.input_audio_transcription.completed',
						item_id: 'item-1',
						transcript,
					}),
				);
			});
		});

		client = new SttClient(`http://127.0.0.1:${address.port}`);
		const transcripts: SttTranscriptEvent[] = [];
		const stream = await client.createStream(
			{ sessionId: 'meet-session-1', sampleRate: 24000 },
			(event) => transcripts.push(event),
		);
		stream.sendAudio(Buffer.alloc(4800));
		stream.markFinal(100);
		await stream.close();

		expect(transcripts).toEqual([
			{
				text: 'tentative guess',
				isFinal: false,
				durationMs: 100,
				sequence: 1,
			},
			{ text: expected, isFinal: true, durationMs: 100, sequence: 2 },
		]);
	});

	it('reports a configured Realtime stream closing unexpectedly', async () => {
		server = createServer((_request, response) => {
			response.writeHead(200, { 'Content-Type': 'application/json' });
			response.end('{"status":"ok"}');
		});
		websocketServer = new WebSocketServer({ server, path: '/v1/realtime' });
		await new Promise<void>((resolve) =>
			server!.listen(0, '127.0.0.1', resolve),
		);
		const address = server.address();
		if (!address || typeof address === 'string')
			throw new Error('Missing test server address');

		let serverSocket: WebSocket | undefined;
		websocketServer.on('connection', (socket) => {
			serverSocket = socket;
			socket.send(JSON.stringify({ type: 'session.created' }));
			socket.on('message', (raw) => {
				const event = fromPartial<ClientEvent>(JSON.parse(raw.toString()));
				if (event.type === 'session.update') {
					socket.send(JSON.stringify({ type: 'session.updated' }));
				}
			});
		});

		client = new SttClient(`http://127.0.0.1:${address.port}`);
		const stream = await client.createStream(
			{
				sessionId: 'meet-session-1',
				sampleRate: 24000,
			},
			vi.fn(),
		);
		const unexpectedClose = vi.fn();
		stream.onUnexpectedClose(unexpectedClose);

		serverSocket?.close(1011, 'backend failure');
		await vi.waitFor(() => expect(unexpectedClose).toHaveBeenCalledTimes(1));
		await stream.close();
		expect(unexpectedClose).toHaveBeenCalledTimes(1);
	});

	it('fails the stream when outbound WebSocket buffering exceeds its bound', async () => {
		server = createServer((_request, response) => response.end('ok'));
		websocketServer = new WebSocketServer({ server, path: '/v1/realtime' });
		await new Promise<void>((resolve) =>
			server!.listen(0, '127.0.0.1', resolve),
		);
		const address = server.address();
		if (!address || typeof address === 'string')
			throw new Error('Missing test server address');
		websocketServer.on('connection', (socket) => {
			socket.send(JSON.stringify({ type: 'session.created' }));
			socket.on('message', (raw) => {
				const event = fromPartial<ClientEvent>(JSON.parse(raw.toString()));
				if (event.type === 'session.update') {
					socket.send(JSON.stringify({ type: 'session.updated' }));
				}
			});
		});
		client = new SttClient(`http://127.0.0.1:${address.port}`);
		const stream = await client.createStream(
			{
				sessionId: 'meet-session-1',
				sampleRate: 24000,
			},
			vi.fn(),
		);
		const unexpectedClose = vi.fn();
		stream.onUnexpectedClose(unexpectedClose);
		const socket = stream['socket'];
		Object.defineProperty(socket, 'bufferedAmount', { value: 1024 * 1024 });

		expect(stream.sendAudio(Buffer.alloc(2))).toBe(false);

		expect(unexpectedClose).toHaveBeenCalledOnce();
		await vi.waitFor(() => expect(socket.readyState).toBe(socket.CLOSED));
	});

	it('delivers an unexpected close that occurs before listener registration', async () => {
		server = createServer((_request, response) => {
			response.writeHead(200, { 'Content-Type': 'application/json' });
			response.end('{"status":"ok"}');
		});
		websocketServer = new WebSocketServer({ server, path: '/v1/realtime' });
		await new Promise<void>((resolve) =>
			server!.listen(0, '127.0.0.1', resolve),
		);
		const address = server.address();
		if (!address || typeof address === 'string')
			throw new Error('Missing test server address');

		let signalServerSocketClosed: () => void = () => {};
		const serverSocketClosed = new Promise<void>((resolve) => {
			signalServerSocketClosed = resolve;
		});
		websocketServer.on('connection', (socket) => {
			socket.once('close', signalServerSocketClosed);
			socket.send(JSON.stringify({ type: 'session.created' }));
			socket.on('message', (raw) => {
				const event = fromPartial<ClientEvent>(JSON.parse(raw.toString()));
				if (event.type === 'session.update') {
					socket.send(JSON.stringify({ type: 'session.updated' }), () => {
						socket.close(1011, 'backend failure');
					});
				}
			});
		});

		client = new SttClient(`http://127.0.0.1:${address.port}`);
		const stream = await client.createStream(
			{
				sessionId: 'meet-session-1',
				sampleRate: 24000,
			},
			vi.fn(),
		);
		await serverSocketClosed;
		const unexpectedClose = vi.fn();

		stream.onUnexpectedClose(unexpectedClose);

		await vi.waitFor(() => expect(unexpectedClose).toHaveBeenCalledTimes(1));
		await stream.close();
	});

	it('sends the configured API key as a bearer token', async () => {
		const authHeaders: (string | undefined)[] = [];
		server = createServer((request, response) => {
			authHeaders.push(request.headers.authorization);
			response.writeHead(200, { 'Content-Type': 'application/json' });
			response.end('{"status":"ok"}');
		});
		websocketServer = new WebSocketServer({ server, path: '/v1/realtime' });
		await new Promise<void>((resolve) =>
			server!.listen(0, '127.0.0.1', resolve),
		);
		const address = server.address();
		if (!address || typeof address === 'string')
			throw new Error('Missing test server address');
		websocketServer.on('connection', (socket, request) => {
			authHeaders.push(request.headers.authorization);
			socket.send(JSON.stringify({ type: 'session.created' }));
			socket.on('message', (raw) => {
				const event = fromPartial<ClientEvent>(JSON.parse(raw.toString()));
				if (event.type === 'session.update') {
					socket.send(JSON.stringify({ type: 'session.updated' }));
				}
			});
		});

		client = new SttClient(`http://127.0.0.1:${address.port}`, 'test-key');
		await vi.waitFor(() => expect(client.isAvailable()).toBe(true));
		const stream = await client.createStream(
			{
				sessionId: 'meet-session-1',
				sampleRate: 24000,
			},
			vi.fn(),
		);

		expect(
			authHeaders.filter((header) => header === 'Bearer test-key'),
		).toHaveLength(2);
		await stream.close();
	});

	it('keeps a configured quiet stream alive without sending audio', async () => {
		server = createServer((_request, response) => {
			response.setHeader('X-STT-Session-Ping', '1');
			response.end('{"status":"ok"}');
		});
		websocketServer = new WebSocketServer({ server, path: '/v1/realtime' });
		await new Promise<void>((resolve) =>
			server!.listen(0, '127.0.0.1', resolve),
		);
		const address = server.address();
		if (!address || typeof address === 'string')
			throw new Error('Missing test server address');
		websocketServer.on('connection', (socket) => {
			socket.send(JSON.stringify({ type: 'session.created' }));
			socket.on('message', (raw) => {
				if (
					fromPartial<ClientEvent>(JSON.parse(raw.toString())).type ===
					'session.update'
				)
					socket.send(JSON.stringify({ type: 'session.updated' }));
			});
		});

		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
		client = new SttClient(`http://127.0.0.1:${address.port}`);
		await vi.waitFor(() => expect(client?.isAvailable()).toBe(true));
		const stream = await client.createStream(
			{ sessionId: 'quiet-participant', sampleRate: 24000 },
			vi.fn(),
		);
		const socket = stream['socket'];
		const send = vi.spyOn(socket, 'send');
		try {
			await vi.advanceTimersByTimeAsync(15_000);
			expect(send).toHaveBeenCalledWith(
				JSON.stringify({ type: 'session.ping' }),
			);
			expect(send).toHaveBeenCalledTimes(1);
			await stream.close();
			await vi.advanceTimersByTimeAsync(15_000);
			expect(send).toHaveBeenCalledTimes(1);
		} finally {
			vi.useRealTimers();
			await stream.close();
		}
	});

	it('does not send a custom heartbeat to a backend without support', async () => {
		server = createServer((_request, response) =>
			response.end('{"status":"ok"}'),
		);
		websocketServer = new WebSocketServer({ server, path: '/v1/realtime' });
		await new Promise<void>((resolve) =>
			server!.listen(0, '127.0.0.1', resolve),
		);
		const address = server.address();
		if (!address || typeof address === 'string')
			throw new Error('Missing test server address');
		websocketServer.on('connection', (socket) => {
			socket.send(JSON.stringify({ type: 'session.created' }));
			socket.on('message', (raw) => {
				if (
					fromPartial<ClientEvent>(JSON.parse(raw.toString())).type ===
					'session.update'
				)
					socket.send(JSON.stringify({ type: 'session.updated' }));
			});
		});

		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
		client = new SttClient(`http://127.0.0.1:${address.port}`);
		await vi.waitFor(() => expect(client?.isAvailable()).toBe(true));
		const stream = await client.createStream(
			{ sessionId: 'external-participant', sampleRate: 24000 },
			vi.fn(),
		);
		const socket = stream['socket'];
		const send = vi.spyOn(socket, 'send');
		try {
			await vi.advanceTimersByTimeAsync(30_000);
			expect(send).not.toHaveBeenCalled();
		} finally {
			vi.useRealTimers();
			await stream.close();
		}
	});

	it('keeps the backend available when a stream exceeds its capacity', async () => {
		server = createServer((_request, response) =>
			response.end('{"status":"ok"}'),
		);
		websocketServer = new WebSocketServer({ server, path: '/v1/realtime' });
		await new Promise<void>((resolve) =>
			server!.listen(0, '127.0.0.1', resolve),
		);
		const address = server.address();
		if (!address || typeof address === 'string')
			throw new Error('Missing test server address');
		websocketServer.on('connection', (socket) =>
			socket.close(1013, 'STT stream capacity reached'),
		);

		client = new SttClient(`http://127.0.0.1:${address.port}`);
		await vi.waitFor(() => expect(client?.isAvailable()).toBe(true));
		await expect(
			client.createStream(
				{ sessionId: 'extra-participant', sampleRate: 24000 },
				vi.fn(),
			),
		).rejects.toBeInstanceOf(SttCapacityError);
		expect(client.isAvailable()).toBe(true);
	});

	it('treats a missing health endpoint as unavailable', async () => {
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			fromPartial<Response>({
				ok: false,
				status: 404,
			}),
		);
		client = new SttClient('http://stt.example');
		const internals = client;

		internals['checkHealth']();

		await vi.waitFor(() =>
			expect(internals['healthCheckInFlight']).toBe(false),
		);
		expect(client.isAvailable()).toBe(false);
	});

	it('notifies after each unhealthy-to-healthy recovery', async () => {
		const fetchMock = vi
			.spyOn(globalThis, 'fetch')
			.mockResolvedValueOnce(fromPartial<Response>({ ok: false, status: 503 }))
			.mockResolvedValueOnce(fromPartial<Response>({ ok: true }))
			.mockResolvedValueOnce(fromPartial<Response>({ ok: false, status: 503 }))
			.mockResolvedValueOnce(fromPartial<Response>({ ok: true }));
		client = new SttClient('http://stt.example');
		const recovered = vi.fn();
		client.onAvailable(recovered);
		const internals = client;

		await vi.waitFor(() =>
			expect(internals['healthCheckInFlight']).toBe(false),
		);
		internals['checkHealth']();
		await vi.waitFor(() => expect(recovered).toHaveBeenCalledTimes(1));
		await vi.waitFor(() =>
			expect(internals['healthCheckInFlight']).toBe(false),
		);
		internals['checkHealth']();
		await vi.waitFor(() =>
			expect(internals['healthCheckInFlight']).toBe(false),
		);
		expect(client.isAvailable()).toBe(false);
		internals['checkHealth']();
		await vi.waitFor(() => expect(recovered).toHaveBeenCalledTimes(2));

		expect(fetchMock).toHaveBeenCalledTimes(4);
	});

	it('aborts a health check after its timeout', async () => {
		vi.useFakeTimers();
		let signal: AbortSignal | undefined;
		vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => {
			signal = init?.signal ?? undefined;
			return new Promise((_resolve, reject) => {
				signal?.addEventListener('abort', () => reject(signal?.reason));
			});
		});

		client = new SttClient('http://stt.example');
		await vi.advanceTimersByTimeAsync(5000);

		expect(signal?.aborted).toBe(true);
	});

	it('destroy aborts an in-flight health check', () => {
		let signal: AbortSignal | undefined;
		vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => {
			signal = init?.signal ?? undefined;
			return new Promise((_resolve, reject) => {
				signal?.addEventListener('abort', () => reject(signal?.reason));
			});
		});
		client = new SttClient('http://stt.example');

		client.destroy();

		expect(signal?.aborted).toBe(true);
		expect(client.isAvailable()).toBe(false);
	});

	it('uses /v1/models health check, intent=transcription, and gateway-mode session.update when model is configured', async () => {
		let upgradeUrl: string | undefined;
		let healthPath: string | undefined;
		let authHeader: string | undefined;
		let sawSessionUpdate = false;
		let sessionModel: unknown;
		let sessionLanguage: unknown;
		server = createServer((req, res) => {
			healthPath = req.url;
			authHeader = req.headers.authorization;
			if (req.url === '/openai/v1/models') {
				res.writeHead(200, { 'Content-Type': 'application/json' });
				res.end(JSON.stringify({ data: [{ id: 'morph/transcribe-live' }] }));
				return;
			}
			res.writeHead(404);
			res.end();
		});
		websocketServer = new WebSocketServer({
			server,
			path: '/openai/v1/realtime',
		});
		websocketServer.on('connection', (socket: WebSocket, req) => {
			upgradeUrl = req.url;
			socket.send(JSON.stringify({ type: 'session.created' }));
			socket.on('message', (raw) => {
				const event: unknown = JSON.parse(raw.toString());
				if (
					typeof event === 'object' &&
					event !== null &&
					'type' in event &&
					event.type === 'session.update'
				) {
					if (
						'session' in event &&
						typeof event.session === 'object' &&
						event.session !== null &&
						'audio' in event.session
					) {
						const audio = event.session.audio;
						if (
							typeof audio === 'object' &&
							audio !== null &&
							'input' in audio &&
							typeof audio.input === 'object' &&
							audio.input !== null &&
							'transcription' in audio.input &&
							typeof audio.input.transcription === 'object' &&
							audio.input.transcription !== null
						) {
							sessionModel =
								'model' in audio.input.transcription
									? audio.input.transcription.model
									: undefined;
							sessionLanguage =
								'language' in audio.input.transcription
									? audio.input.transcription.language
									: undefined;
						}
					}
					sawSessionUpdate = true;
					socket.send(JSON.stringify({ type: 'session.updated' }));
				}
			});
		});
		await new Promise<void>((resolve) =>
			server!.listen(0, '127.0.0.1', resolve),
		);
		const address = server.address();
		if (!address || typeof address === 'string') throw new Error('no address');

		client = new SttClient(
			`http://127.0.0.1:${address.port}/openai/v1`,
			'gw-key',
			'morph/transcribe-live',
		);
		await vi.waitFor(() => expect(client?.isAvailable()).toBe(true));
		expect(healthPath).toBe('/openai/v1/models');
		expect(authHeader).toBe('Bearer gw-key');

		const stream = await client.createStream(
			{ sessionId: 'session-1', sampleRate: 16000 },
			() => {},
		);
		expect(upgradeUrl).toBe(
			'/openai/v1/realtime?intent=transcription&model=morph%2Ftranscribe-live',
		);
		expect(sawSessionUpdate).toBe(true);
		expect(sessionModel).toBeUndefined();
		expect(sessionLanguage).toBeUndefined();
		await stream.close();
	});

	it('marks model-mode health check unavailable when model is unlisted or response is non-JSON', async () => {
		let body = '<html>not json</html>';
		server = createServer((_req, res) => {
			res.writeHead(200, { 'Content-Type': 'text/html' });
			res.end(body);
		});
		await new Promise<void>((resolve) =>
			server!.listen(0, '127.0.0.1', resolve),
		);
		const address = server.address();
		if (!address || typeof address === 'string') throw new Error('no address');

		client = new SttClient(
			`http://127.0.0.1:${address.port}/openai`,
			'gw-key',
			'qwen3-asr-1.7b',
		);
		const internals = fromPartial<{
			healthCheckInFlight: boolean;
			checkHealth: () => void;
		}>(client);
		await vi.waitFor(() => expect(internals.healthCheckInFlight).toBe(false));
		expect(client.isAvailable()).toBe(false);

		body = JSON.stringify({ data: [{ id: 'other-model' }] });
		internals.checkHealth();
		await vi.waitFor(() => expect(internals.healthCheckInFlight).toBe(false));
		expect(client.isAvailable()).toBe(false);
	});
});
