import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoomSttPool } from './RoomSttPool';
import type { ISttClient, ISttStream, SttTranscriptEvent } from './SttClient';

interface FakeStream {
	stream: ISttStream;
	sent: Buffer[];
	commits: number[];
	closed: boolean;
	emit: (event: SttTranscriptEvent) => void;
	drop: () => void;
}

function createFakeUpstream() {
	const created: FakeStream[] = [];
	const client: ISttClient = {
		isAvailable: () => true,
		onAvailable: vi.fn(),
		createStream: vi.fn(async (_meta, onTranscript) => {
			let onClose: (() => void) | null = null;
			const record: FakeStream = {
				sent: [],
				commits: [],
				closed: false,
				emit: (event) => onTranscript(event),
				drop: () => {
					record.closed = true;
					onClose?.();
				},
				stream: {
					sendAudio: (frame) => {
						record.sent.push(Buffer.from(frame));
						return true;
					},
					markFinal: (durationMs) => {
						record.commits.push(durationMs);
					},
					onUnexpectedClose: (listener) => {
						onClose = listener;
					},
					close: async () => {
						record.closed = true;
					},
				},
			};
			created.push(record);
			return record.stream;
		}),
	};
	return { client, created };
}

describe('RoomSttPool', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it('opens zero upstream sockets until speech arrives and reuses one warm socket across speakers', async () => {
		const upstream = createFakeUpstream();
		const pool = new RoomSttPool(upstream.client, 30_000);
		const aliceEvents: SttTranscriptEvent[] = [];
		const bobEvents: SttTranscriptEvent[] = [];

		const alice = await pool.createStream(
			{ sessionId: 'alice', sampleRate: 16000 },
			(ev) => aliceEvents.push(ev),
		);
		const bob = await pool.createStream(
			{ sessionId: 'bob', sampleRate: 16000 },
			(ev) => bobEvents.push(ev),
		);
		expect(upstream.created).toHaveLength(0);

		alice.sendAudio(Buffer.from([1, 2]));
		alice.markFinal(500);
		await vi.waitFor(() => expect(upstream.created[0]?.commits).toEqual([500]));
		expect(upstream.created).toHaveLength(1);
		expect(upstream.created[0]?.sent).toHaveLength(1);

		upstream.created[0]?.emit({
			text: 'hi from alice',
			isFinal: true,
			durationMs: 500,
			sequence: 1,
		});
		expect(aliceEvents.map((e) => e.text)).toEqual(['hi from alice']);

		bob.sendAudio(Buffer.from([3, 4]));
		bob.markFinal(400);
		expect(upstream.created).toHaveLength(1);
		upstream.created[0]?.emit({
			text: 'hi from bob',
			isFinal: true,
			durationMs: 400,
			sequence: 2,
		});
		expect(bobEvents.map((e) => e.text)).toEqual(['hi from bob']);
		expect(aliceEvents).toHaveLength(1);

		await alice.close();
		await bob.close();
		await pool.close();
	});

	it('opens a second socket on crosstalk and immediately closes the extra socket once final lands', async () => {
		const upstream = createFakeUpstream();
		const pool = new RoomSttPool(upstream.client, 30_000);
		const alice = await pool.createStream(
			{ sessionId: 'alice', sampleRate: 16000 },
			vi.fn(),
		);
		const bob = await pool.createStream(
			{ sessionId: 'bob', sampleRate: 16000 },
			vi.fn(),
		);

		alice.sendAudio(Buffer.from([1, 2]));
		await vi.waitFor(() => expect(upstream.created[0]?.sent).toHaveLength(1));

		bob.sendAudio(Buffer.from([3, 4]));
		await vi.waitFor(() => expect(upstream.created[1]?.sent).toHaveLength(1));

		alice.markFinal(300);
		bob.markFinal(300);
		upstream.created[0]?.emit({
			text: 'alice',
			isFinal: true,
			durationMs: 300,
			sequence: 1,
		});
		upstream.created[1]?.emit({
			text: 'bob',
			isFinal: true,
			durationMs: 300,
			sequence: 1,
		});
		await vi.waitFor(() => expect(upstream.created[1]?.closed).toBe(true));
		expect(upstream.created[0]?.closed).toBe(false);

		await pool.close();
	});

	it('closes the warm socket after idleTimeoutMs of room silence', async () => {
		vi.useFakeTimers();
		const upstream = createFakeUpstream();
		const pool = new RoomSttPool(upstream.client, 30_000);
		const alice = await pool.createStream(
			{ sessionId: 'alice', sampleRate: 16000 },
			vi.fn(),
		);

		alice.sendAudio(Buffer.from([1, 2]));
		alice.markFinal(200);
		await vi.waitFor(() => expect(upstream.created[0]?.commits).toEqual([200]));
		upstream.created[0]?.emit({
			text: 'done',
			isFinal: true,
			durationMs: 200,
			sequence: 1,
		});

		await vi.advanceTimersByTimeAsync(29_999);
		expect(upstream.created[0]?.closed).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		expect(upstream.created[0]?.closed).toBe(true);

		await pool.close();
	});

	it('evicts a stuck slot and flushes queued audio if final never arrives', async () => {
		vi.useFakeTimers();
		const upstream = createFakeUpstream();
		const pool = new RoomSttPool(upstream.client, 30_000);
		const aliceEvents: SttTranscriptEvent[] = [];
		const alice = await pool.createStream(
			{ sessionId: 'alice', sampleRate: 16000 },
			(ev) => aliceEvents.push(ev),
		);

		alice.sendAudio(Buffer.from([1, 2]));
		alice.markFinal(200);
		await vi.waitFor(() => expect(upstream.created[0]?.commits).toEqual([200]));

		alice.sendAudio(Buffer.from([3, 4]));
		alice.markFinal(300);

		await vi.advanceTimersByTimeAsync(15_000);
		await vi.waitFor(() => expect(upstream.created[1]?.commits).toEqual([300]));
		expect(upstream.created[0]?.closed).toBe(true);

		upstream.created[1]?.emit({
			text: 'recovered',
			isFinal: true,
			durationMs: 300,
			sequence: 1,
		});
		expect(aliceEvents.map((e) => e.text)).toEqual(['recovered']);

		await pool.close();
	});

	it('coalesces pending frames queued during cold socket acquire into one upstream send', async () => {
		const upstream = createFakeUpstream();
		const pool = new RoomSttPool(upstream.client, 30_000);
		const alice = await pool.createStream(
			{ sessionId: 'alice', sampleRate: 24000 },
			vi.fn(),
		);

		alice.sendAudio(Buffer.from([1, 2]));
		alice.sendAudio(Buffer.from([3, 4]));
		alice.sendAudio(Buffer.from([5, 6]));
		await vi.waitFor(() => expect(upstream.created[0]?.sent).toHaveLength(1));
		expect(upstream.created[0]?.sent[0]).toEqual(
			Buffer.from([1, 2, 3, 4, 5, 6]),
		);

		await alice.close();
		await pool.close();
	});
});
