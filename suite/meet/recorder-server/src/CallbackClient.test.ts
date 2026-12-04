import { createHash } from 'node:crypto';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fromPartial } from '@total-typescript/shoehorn';
import jwt from 'jsonwebtoken';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CallbackClient } from './CallbackClient.js';
import { logger } from './logger.js';
import { safeJobDirectory } from './ManifestStore.js';
import type { JobRecord } from './types.js';

const roots: string[] = [];

afterEach(async () => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	await Promise.all(
		roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
	);
});

describe('CallbackClient', () => {
	it('retries a connection reset with the same progress and fresh authorization', async () => {
		const fetch = vi
			.fn()
			.mockRejectedValueOnce(
				new TypeError('fetch failed', {
					cause: Object.assign(new Error('connection reset'), {
						code: 'ECONNRESET',
					}),
				}),
			)
			.mockResolvedValue(
				new Response(
					JSON.stringify({
						message: { protocol_version: 1, budget_bytes: 2_000_000 },
					}),
				),
			);
		vi.stubGlobal('fetch', fetch);
		const log = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
		const secret = 's'.repeat(32);
		const client = new CallbackClient({
			origin: 'https://site.test',
			site: 'site.test',
			secret,
			dataRoot: '/tmp',
			sleep: async () => undefined,
		});
		await expect(
			client.segmentProgress(
				fromPartial<JobRecord>({ job: 'job', recording: 'recording' }),
				1_234_567,
			),
		).resolves.toBe(2_000_000);
		expect(fetch).toHaveBeenCalledTimes(2);
		const [first, second] = fetch.mock.calls.map((call) => call[1]);
		expect(first.body).toBe(second.body);
		const claims = [first, second].map((request) =>
			jwt.verify(
				String(
					new Headers(request.headers).get('X-Meet-Recorder-Authorization'),
				).slice(7),
				secret,
			),
		);
		expect(claims[0]).toMatchObject({ operation_id: '1234567' });
		expect(claims[1]).toMatchObject({ operation_id: '1234567' });
		expect(claims[0]).not.toEqual(claims[1]);
		expect(log).toHaveBeenCalledWith(
			expect.objectContaining({
				job: 'job',
				status: 'retrying',
				reason: 'ECONNRESET',
			}),
		);
		expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
	});

	it.each([408, 429, 500, 502, 503, 504])(
		'retries transient HTTP %i',
		async (status) => {
			const fetch = vi
				.fn()
				.mockResolvedValueOnce(new Response('upstream unavailable', { status }))
				.mockResolvedValue(
					new Response(
						JSON.stringify({
							message: { protocol_version: 1, budget_bytes: 2_000_000 },
						}),
					),
				);
			vi.stubGlobal('fetch', fetch);
			vi.spyOn(logger, 'error').mockImplementation(() => undefined);
			const client = new CallbackClient({
				origin: 'https://site.test',
				site: 'site.test',
				secret: 's'.repeat(32),
				dataRoot: '/tmp',
				sleep: async () => undefined,
			});
			await expect(
				client.segmentProgress(
					fromPartial<JobRecord>({ job: 'job', recording: 'recording' }),
					1,
				),
			).resolves.toBe(2_000_000);
			expect(fetch).toHaveBeenCalledTimes(2);
		},
	);

	it.each([400, 401, 403, 404, 409, 422])(
		'does not retry a backend refusal with HTTP %i',
		async (status) => {
			const fetch = vi.fn(async () => new Response('refused', { status }));
			vi.stubGlobal('fetch', fetch);
			vi.spyOn(logger, 'error').mockImplementation(() => undefined);
			const sleep = vi.fn(async () => undefined);
			const client = new CallbackClient({
				origin: 'https://site.test',
				site: 'site.test',
				secret: 's'.repeat(32),
				dataRoot: '/tmp',
				sleep,
			});
			await expect(
				client.segmentProgress(
					fromPartial<JobRecord>({ job: 'job', recording: 'recording' }),
					1,
				),
			).rejects.toThrow(`Frappe callback failed with HTTP ${status}`);
			expect(fetch).toHaveBeenCalledTimes(1);
			expect(sleep).not.toHaveBeenCalled();
		},
	);

	it.each([401, 403, 409])(
		'does not retry HTTP %i when its response body disconnects',
		async (status) => {
			const fetch = vi.fn(
				async () =>
					new Response(
						new ReadableStream({
							start(controller) {
								controller.error(new Error('response body disconnected'));
							},
						}),
						{ status },
					),
			);
			vi.stubGlobal('fetch', fetch);
			vi.spyOn(logger, 'error').mockImplementation(() => undefined);
			const client = new CallbackClient({
				origin: 'https://site.test',
				site: 'site.test',
				secret: 's'.repeat(32),
				dataRoot: '/tmp',
				sleep: async () => undefined,
			});
			await expect(
				client.segmentProgress(
					fromPartial<JobRecord>({ job: 'job', recording: 'recording' }),
					1,
				),
			).rejects.toThrow(`Frappe callback failed with HTTP ${status}`);
			expect(fetch).toHaveBeenCalledTimes(1);
		},
	);

	it.each([
		{ configuredMs: 60_000, expectedMs: 10_000 },
		{ configuredMs: 30, expectedMs: 30 },
	])(
		'cancels stalled requests after $expectedMs ms and gives up after three attempts',
		async ({ configuredMs, expectedMs }) => {
			vi.useFakeTimers();
			vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
				const controller = new AbortController();
				setTimeout(
					() => controller.abort(new DOMException('Timed out', 'TimeoutError')),
					ms,
				);
				return controller.signal;
			});
			const cancellations: number[] = [];
			const fetch = vi.fn(
				(_url: URL, request: RequestInit) =>
					new Promise<Response>((_resolve, reject) => {
						const started = performance.now();
						const signal = request.signal;
						if (!signal) {
							reject(new Error('request has no cancellation signal'));
							return;
						}
						signal.addEventListener(
							'abort',
							() => {
								cancellations.push(performance.now() - started);
								reject(signal.reason);
							},
							{ once: true },
						);
					}),
			);
			vi.stubGlobal('fetch', fetch);
			vi.spyOn(logger, 'error').mockImplementation(() => undefined);
			const client = new CallbackClient({
				origin: 'https://site.test',
				site: 'site.test',
				secret: 's'.repeat(32),
				dataRoot: '/tmp',
				timeoutMs: configuredMs,
				sleep: async () => undefined,
			});
			const outcome = client
				.segmentProgress(
					fromPartial<JobRecord>({ job: 'job', recording: 'recording' }),
					1,
				)
				.catch((error: unknown) => error);
			for (const attempt of [1, 2, 3]) {
				expect(fetch).toHaveBeenCalledTimes(attempt);
				await vi.advanceTimersByTimeAsync(expectedMs - 1);
				expect(cancellations).toHaveLength(attempt - 1);
				await vi.advanceTimersByTimeAsync(1);
				expect(cancellations).toHaveLength(attempt);
			}
			expect(await outcome).toMatchObject({
				message: 'Frappe callback transport failed: timeout',
			});
			expect(fetch).toHaveBeenCalledTimes(3);
			expect(cancellations).toEqual([expectedMs, expectedMs, expectedMs]);
		},
	);

	it('stops retrying after three connection failures and logs the final failure', async () => {
		const fetch = vi.fn().mockRejectedValue(
			new TypeError('fetch failed', {
				cause: Object.assign(new Error('connection reset'), {
					code: 'ECONNRESET',
				}),
			}),
		);
		vi.stubGlobal('fetch', fetch);
		const log = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
		const client = new CallbackClient({
			origin: 'https://site.test',
			site: 'site.test',
			secret: 's'.repeat(32),
			dataRoot: '/tmp',
			sleep: async () => undefined,
		});
		await expect(
			client.segmentProgress(
				fromPartial<JobRecord>({ job: 'job', recording: 'recording' }),
				1,
			),
		).rejects.toThrow('Frappe callback transport failed: ECONNRESET');
		expect(fetch).toHaveBeenCalledTimes(3);
		expect(log).toHaveBeenLastCalledWith(
			expect.objectContaining({
				job: 'job',
				status: 'exhausted',
				reason: 'ECONNRESET',
			}),
		);
	});

	it('does not retry or expose response bytes when a success response is invalid JSON', async () => {
		const fetch = vi.fn(async () => new Response('sensitive response bytes'));
		vi.stubGlobal('fetch', fetch);
		const log = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
		const client = new CallbackClient({
			origin: 'https://site.test',
			site: 'site.test',
			secret: 's'.repeat(32),
			dataRoot: '/tmp',
		});
		await expect(
			client.segmentProgress(
				fromPartial<JobRecord>({ job: 'job', recording: 'recording' }),
				1,
			),
		).rejects.toThrow('invalid Frappe callback response');
		expect(fetch).toHaveBeenCalledTimes(1);
		expect(JSON.stringify(log.mock.calls)).not.toContain(
			'sensitive response bytes',
		);
	});

	it('reports segment progress with the captured byte operation ID', async () => {
		const fetch = vi.fn(
			async () =>
				new Response(
					JSON.stringify({
						message: { protocol_version: 1, budget_bytes: 2_000_000 },
					}),
					{
						status: 200,
					},
				),
		);
		vi.stubGlobal('fetch', fetch);
		const secret = 's'.repeat(32);
		const job = fromPartial<JobRecord>({
			job: 'job',
			site: 'site.test',
			origin: 'https://site.test',
			room: 'room',
			recording: 'recording',
		});

		await expect(
			new CallbackClient({
				origin: 'https://site.test',
				site: 'site.test',
				secret,
				dataRoot: '/tmp',
			}).segmentProgress(job, 1_234_567),
		).resolves.toBe(2_000_000);

		expect(String(fetch.mock.calls[0]?.[0])).toContain(
			'recorder_segment_progress',
		);
		const body = String(fetch.mock.calls[0]?.[1]?.body);
		expect(JSON.parse(body)).toEqual({
			protocol_version: 1,
			recording_id: 'recording',
			job: 'job',
			captured_bytes: 1_234_567,
		});
		const authorization = new Headers(fetch.mock.calls[0]?.[1]?.headers).get(
			'X-Meet-Recorder-Authorization',
		);
		expect(
			jwt.verify(String(authorization).replace('Bearer ', ''), secret),
		).toMatchObject({
			protocol_version: 1,
			operation: 'segment_progress',
			operation_id: '1234567',
			body_sha256: createHash('sha256').update(body).digest('hex'),
		});
	});

	it.each([
		{ protocol_version: 1, budget_bytes: -1 },
		{ protocol_version: 1, budget_bytes: 1.5 },
		{ protocol_version: 1, budget_bytes: '2000000' },
		{ protocol_version: 1, budget_bytes: 2_000_000, extra: true },
		{ protocol_version: 2, budget_bytes: 2_000_000 },
		{ budget_bytes: 2_000_000 },
	])('rejects an invalid segment progress response %#', async (message) => {
		vi.stubGlobal(
			'fetch',
			vi.fn(
				async () =>
					new Response(JSON.stringify({ message }), {
						status: 200,
					}),
			),
		);
		await expect(
			new CallbackClient({
				origin: 'https://site.test',
				site: 'site.test',
				secret: 's'.repeat(32),
				dataRoot: '/tmp',
			}).segmentProgress(
				fromPartial<JobRecord>({
					job: 'job',
					recording: 'recording',
				}),
				1,
			),
		).rejects.toThrow('invalid Frappe callback response');
	});

	it('requires the exact Frappe response wrapper', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(
				async () =>
					new Response(
						JSON.stringify({
							message: { protocol_version: 1, budget_bytes: 2_000_000 },
							extra: true,
						}),
					),
			),
		);
		await expect(
			new CallbackClient({
				origin: 'https://site.test',
				site: 'site.test',
				secret: 's'.repeat(32),
				dataRoot: '/tmp',
			}).segmentProgress(
				fromPartial<JobRecord>({ job: 'job', recording: 'recording' }),
				1,
			),
		).rejects.toThrow('invalid Frappe callback response');
	});

	it('publishes an ordered startup milestone with its durable timestamp', async () => {
		const fetch = vi.fn(
			async () =>
				new Response(
					JSON.stringify({
						message: { protocol_version: 1, status: 'Starting' },
					}),
					{
						status: 200,
						headers: { 'Content-Type': 'application/json' },
					},
				),
		);
		vi.stubGlobal('fetch', fetch);
		const job = fromPartial<JobRecord>({
			job: 'job',
			site: 'site.test',
			origin: 'https://site.test',
			room: 'room',
			recording: 'recording',
			state: 'proof_complete',
			event_sequence: 3,
			configured_at: '2026-08-30T11:59:59.000Z',
			proof_completed_at: '2026-08-30T12:00:00.000Z',
		});

		await new CallbackClient({
			origin: 'https://site.test',
			site: 'site.test',
			secret: 's'.repeat(32),
			dataRoot: '/tmp',
		}).startup(job);

		expect(String(fetch.mock.calls[0]?.[0])).toContain(
			'recorder_startup_progress',
		);
		expect(fetch).toHaveBeenCalledTimes(2);
		expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({
			protocol_version: 1,
			recording_id: 'recording',
			job: 'job',
			event_sequence: 2,
			milestone: 'configured',
			occurred_at: '2026-08-30T11:59:59.000Z',
		});
		expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))).toEqual({
			protocol_version: 1,
			recording_id: 'recording',
			job: 'job',
			event_sequence: 3,
			milestone: 'proof_complete',
			occurred_at: '2026-08-30T12:00:00.000Z',
		});
	});

	it('keeps retrying the final startup milestone until acknowledged', async () => {
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
			.mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
			.mockResolvedValue(
				new Response(
					JSON.stringify({
						message: { protocol_version: 1, status: 'Recording' },
					}),
					{
						status: 200,
						headers: { 'Content-Type': 'application/json' },
					},
				),
			);
		vi.stubGlobal('fetch', fetch);
		const job = fromPartial<JobRecord>({
			job: 'job',
			site: 'site.test',
			origin: 'https://site.test',
			room: 'room',
			recording: 'recording',
			state: 'configured',
			event_sequence: 2,
			configured_at: '2026-08-30T12:00:00.000Z',
		});

		await new CallbackClient({
			origin: 'https://site.test',
			site: 'site.test',
			secret: 's'.repeat(32),
			dataRoot: '/tmp',
			sleep: async () => undefined,
		}).startup(job);

		expect(fetch).toHaveBeenCalledTimes(3);
	});

	it('publishes recorder interruption with the next lifecycle sequence', async () => {
		const fetch = vi.fn(
			async () =>
				new Response(
					JSON.stringify({
						message: { protocol_version: 1, status: 'Interrupted' },
					}),
					{
						status: 200,
						headers: { 'Content-Type': 'application/json' },
					},
				),
		);
		vi.stubGlobal('fetch', fetch);
		const job = fromPartial<JobRecord>({
			job: 'job',
			site: 'site.test',
			origin: 'https://site.test',
			room: 'room',
			recording: 'recording',
			state: 'interrupted',
			health_reason: 'connection_lost',
			interruption_id: '11111111-1111-4111-8111-111111111111',
			interrupted_at: '2026-08-30T12:00:00.000Z',
			interruption_deadline: '2026-08-30T12:01:00.000Z',
			omission_started_at: '2026-08-30T11:59:30.000Z',
		});

		await new CallbackClient({
			origin: 'https://site.test',
			site: 'site.test',
			secret: 's'.repeat(32),
			dataRoot: '/tmp',
		}).interrupted(job);

		expect(String(fetch.mock.calls[0]?.[0])).toContain('recorder_interrupted');
		expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({
			protocol_version: 1,
			recording_id: 'recording',
			job: 'job',
			event_sequence: 2,
			reason_code: 'capture_interrupted',
			interruption_id: '11111111-1111-4111-8111-111111111111',
			interrupted_at: '2026-08-30T12:00:00.000Z',
			interruption_deadline: '2026-08-30T12:01:00.000Z',
			omission_started_at: '2026-08-30T11:59:30.000Z',
		});
		job.health_reason = 'projection_invalid';
		await new CallbackClient({
			origin: 'https://site.test',
			site: 'site.test',
			secret: 's'.repeat(32),
			dataRoot: '/tmp',
		}).interrupted(job);
		expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body)).reason_code).toBe(
			'projection_invalid',
		);
	});

	it('publishes recovery for the active interruption sequence', async () => {
		const fetch = vi.fn(
			async () =>
				new Response(
					JSON.stringify({
						message: { protocol_version: 1, status: 'Recording' },
					}),
					{
						status: 200,
						headers: { 'Content-Type': 'application/json' },
					},
				),
		);
		vi.stubGlobal('fetch', fetch);
		const job = fromPartial<JobRecord>({
			job: 'job',
			site: 'site.test',
			origin: 'https://site.test',
			room: 'room',
			recording: 'recording',
			state: 'capture_ready',
			interruption_id: '11111111-1111-4111-8111-111111111111',
			resumed_capture_started_at: '2026-08-30T12:00:10.000Z',
			recovered_at: '2026-08-30T12:00:40.000Z',
		});

		await new CallbackClient({
			origin: 'https://site.test',
			site: 'site.test',
			secret: 's'.repeat(32),
			dataRoot: '/tmp',
		}).recovered(job);

		expect(String(fetch.mock.calls[0]?.[0])).toContain('recorder_recovered');
		expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({
			protocol_version: 1,
			recording_id: 'recording',
			job: 'job',
			event_sequence: 2,
			interruption_id: '11111111-1111-4111-8111-111111111111',
			resumed_capture_started_at: '2026-08-30T12:00:10.000Z',
			recovered_at: '2026-08-30T12:00:40.000Z',
		});
	});

	it('publishes replacement readiness with the exact authenticated body and bounded retries', async () => {
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
			.mockResolvedValue(
				new Response(
					JSON.stringify({
						message: { protocol_version: 1, status: 'Interrupted' },
					}),
					{
						status: 200,
					},
				),
			);
		vi.stubGlobal('fetch', fetch);
		const publicJwk = {
			kty: 'EC' as const,
			crv: 'P-256' as const,
			x: 'axfR8uEsQkf4vOblY6RA8ncDfYEt6zOg9KE5RdiYwpY',
			y: 'T-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU',
		};
		const job = fromPartial<JobRecord>({
			job: 'job',
			site: 'site.test',
			origin: 'https://site.test',
			room: 'room',
			recording: 'recording',
			state: 'interrupted',
			event_sequence: 7,
			interruption_id: '11111111-1111-4111-8111-111111111111',
			endpoint_generation: 2,
			public_jwk: publicJwk,
			replacement_ready_at: '2026-08-30T12:00:10.000Z',
		});

		await new CallbackClient({
			origin: 'https://site.test',
			site: 'site.test',
			secret: 's'.repeat(32),
			dataRoot: '/tmp',
			sleep: async () => undefined,
		}).replacementReady(job);

		expect(fetch).toHaveBeenCalledTimes(2);
		expect(String(fetch.mock.calls[1]?.[0])).toContain(
			'recorder_replacement_ready',
		);
		const body = String(fetch.mock.calls[1]?.[1]?.body);
		expect(JSON.parse(body)).toEqual({
			protocol_version: 1,
			recording_id: 'recording',
			job: 'job',
			event_sequence: 7,
			interruption_id: '11111111-1111-4111-8111-111111111111',
			endpoint_generation: 2,
			public_jwk: publicJwk,
			ready_at: '2026-08-30T12:00:10.000Z',
		});
		const authorization = new Headers(fetch.mock.calls[1]?.[1]?.headers).get(
			'X-Meet-Recorder-Authorization',
		);
		const claims = fromPartial<jwt.JwtPayload>(
			jwt.verify(String(authorization).replace('Bearer ', ''), 's'.repeat(32)),
		);
		expect(claims).toMatchObject({
			protocol_version: 1,
			operation: 'replacement_ready',
			operation_id: '7',
			body_sha256: createHash('sha256').update(body).digest('hex'),
		});
	});

	it('propagates final replacement callback failure', async () => {
		const fetch = vi.fn(
			async () => new Response('unavailable', { status: 503 }),
		);
		vi.stubGlobal('fetch', fetch);
		await expect(
			new CallbackClient({
				origin: 'https://site.test',
				site: 'site.test',
				secret: 's'.repeat(32),
				dataRoot: '/tmp',
				sleep: async () => undefined,
			}).replacementReady(
				fromPartial<JobRecord>({
					job: 'job',
					site: 'site.test',
					origin: 'https://site.test',
					room: 'room',
					recording: 'recording',
					state: 'interrupted',
					event_sequence: 7,
					interruption_id: '11111111-1111-4111-8111-111111111111',
					endpoint_generation: 2,
					public_jwk: {
						kty: 'EC',
						crv: 'P-256',
						x: 'axfR8uEsQkf4vOblY6RA8ncDfYEt6zOg9KE5RdiYwpY',
						y: 'T-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU',
					},
					replacement_ready_at: '2026-08-30T12:00:10.000Z',
				}),
			),
		).rejects.toThrow('HTTP 503');
		expect(fetch).toHaveBeenCalledTimes(5);
	});

	it('publishes later interruption cycles with their persisted sequence', async () => {
		const fetch = vi.fn(
			async () =>
				new Response(
					JSON.stringify({
						message: { protocol_version: 1, status: 'Interrupted' },
					}),
					{
						status: 200,
						headers: { 'Content-Type': 'application/json' },
					},
				),
		);
		vi.stubGlobal('fetch', fetch);
		const job = fromPartial<JobRecord>({
			job: 'job',
			site: 'site.test',
			origin: 'https://site.test',
			room: 'room',
			recording: 'recording',
			state: 'interrupted',
			event_sequence: 4,
			interruption_id: '22222222-2222-4222-8222-222222222222',
			interrupted_at: '2026-08-30T12:02:00.000Z',
			interruption_deadline: '2026-08-30T12:03:00.000Z',
			omission_started_at: '2026-08-30T12:01:30.000Z',
		});

		await new CallbackClient({
			origin: 'https://site.test',
			site: 'site.test',
			secret: 's'.repeat(32),
			dataRoot: '/tmp',
		}).interrupted(job);

		expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual(
			expect.objectContaining({ event_sequence: 4 }),
		);
	});

	it('polls finalization without replaying completion and deletes only when instructed', async () => {
		const root = join(tmpdir(), `callback-client-${crypto.randomUUID()}`);
		roots.push(root);
		const content = Buffer.from('recording artifact');
		const directory = safeJobDirectory(root, 'job');
		await mkdir(directory, { recursive: true });
		await writeFile(join(directory, 'recording.mp4'), content);
		const job: JobRecord = {
			job: 'job',
			site: 'site.test',
			origin: 'https://site.test',
			room: 'room',
			recording: 'recording',
			limits: {
				budget_bytes: 1000,
				max_ends_at: '2030-01-01T00:00:00Z',
				output: {
					width: 1920,
					height: 1080,
					fps: 30,
					video: 'h264',
					audio: 'aac',
				},
			},
			accepted_at: '2026-01-01T00:00:00.000Z',
			public_jwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' },
			state: 'partial',
			captured_bytes: 17,
			terminal_at: '2026-01-01T00:01:00.000Z',
			artifact: {
				state: 'partial',
				path: 'recording.mp4',
				bytes: content.length,
				sha256: 'a'.repeat(64),
				duration_ms: 1000,
				gaps: [
					{
						started_at: '2026-01-01T00:00:59.000Z',
						reason: 'invalid_final_segment',
					},
				],
			},
			stop_operation_ids: [],
		};
		const requests: Array<{ url: string; init: RequestInit }> = [];
		let retainedWhileProcessing = false;
		const fetch = vi.fn(async (url: URL, init: RequestInit) => {
			requests.push({ url: String(url), init });
			if (requests.length === 6)
				retainedWhileProcessing = await stat(directory).then(
					() => true,
					() => false,
				);
			const message =
				requests.length === 1
					? { offset: '0', complete: false }
					: requests.length === 2
						? { offset: 0, complete: false }
						: requests.length === 3
							? { offset: content.length }
							: requests.length === 4
								? { status: 'Processing' }
								: requests.length === 5
									? { action: 'wait' }
									: { action: 'delete_local', terminal_result: 'Ready' };
			return new Response(
				JSON.stringify({ message: { protocol_version: 1, ...message } }),
				{
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				},
			);
		});
		vi.stubGlobal('fetch', fetch);
		const secret = 's'.repeat(32);

		const progress = vi.fn(async () => undefined);
		const upload = new CallbackClient({
			origin: 'https://site.test',
			site: 'site.test',
			secret,
			dataRoot: root,
			sleep: async () => undefined,
		}).upload(job, progress);
		await upload;

		expect(requests).toHaveLength(6);
		expect(requests[0]?.url).toContain('recorder_stopped');
		expect(requests[1]?.url).toContain('recorder_stopped');
		expect(JSON.parse(String(requests[1]?.init.body))).toMatchObject({
			captured_bytes: 17,
			gaps: [
				{
					started_at: '2026-01-01T00:00:59.000Z',
					ended_at: '2026-01-01T00:01:00.000Z',
					reason_code: 'capture_interrupted',
				},
			],
		});
		const uploadedBody = requests[2]?.init.body;
		if (!(uploadedBody instanceof Uint8Array))
			throw new Error('expected a binary artifact upload');
		expect(Buffer.from(uploadedBody)).toEqual(content);
		expect(requests[3]?.url).toContain('recorder_complete_upload');
		expect(requests[4]?.url).toContain('recorder_finalization_status');
		expect(requests[5]?.url).toContain('recorder_finalization_status');
		expect(
			requests.filter((request) => request.url.includes('recorder_stopped')),
		).toHaveLength(2);
		expect(progress.mock.calls).toEqual([
			['started'],
			['cleanup_authorized', 'Ready'],
			['local_deleted', 'Ready'],
		]);
		expect(retainedWhileProcessing).toBe(true);
		const authorization = new Headers(requests[2]?.init.headers).get(
			'X-Meet-Recorder-Authorization',
		);
		const token = authorization?.slice('Bearer '.length) ?? '';
		expect(jwt.verify(token, secret, { algorithms: ['HS256'] })).toMatchObject({
			protocol_version: 1,
			aud: 'meet-recording-callback',
			site: 'site.test',
			recording: 'recording',
			job: 'job',
			operation: 'upload_chunk',
			body_sha256: createHash('sha256').update(content).digest('hex'),
		});
		expect(requests[2]?.url).toContain('protocol_version=1');
		expect(jwt.decode(token, { complete: true })?.header.typ).toBe(
			'meet-recording-callback+jwt',
		);
		const finalizationBody = Buffer.from(String(requests[4]?.init.body));
		const finalizationAuthorization = new Headers(
			requests[4]?.init.headers,
		).get('X-Meet-Recorder-Authorization');
		const finalizationToken =
			finalizationAuthorization?.slice('Bearer '.length) ?? '';
		expect(
			jwt.verify(finalizationToken, secret, { algorithms: ['HS256'] }),
		).toMatchObject({
			protocol_version: 1,
			aud: 'meet-recording-finalization',
			operation: 'status',
			operation_id: 'status',
			body_sha256: createHash('sha256').update(finalizationBody).digest('hex'),
		});
		expect(jwt.decode(finalizationToken, { complete: true })?.header.typ).toBe(
			'meet-recording-finalization+jwt',
		);
		await expect(stat(directory)).rejects.toThrow();
	});
});

it('resumes from Frappe verified bytes after metadata acknowledgement', async () => {
	const root = join(tmpdir(), `callback-client-${crypto.randomUUID()}`);
	roots.push(root);
	const content = Buffer.from('recording artifact');
	const directory = safeJobDirectory(root, 'job');
	await mkdir(directory, { recursive: true });
	await writeFile(join(directory, 'recording.mp4'), content);
	const job = fromPartial<JobRecord>({
		job: 'job',
		site: 'site.test',
		origin: 'https://site.test',
		room: 'room',
		recording: 'recording',
		state: 'complete',
		finalization_started_at: '2026-01-01T00:01:00.000Z',
		artifact: {
			state: 'complete',
			path: 'recording.mp4',
			bytes: content.length,
			sha256: createHash('sha256').update(content).digest('hex'),
			duration_ms: 1000,
		},
	});
	const requests: Array<{ url: string; init: RequestInit }> = [];
	const fetch = vi.fn(async (url: URL, init: RequestInit) => {
		requests.push({ url: String(url), init });
		const message =
			requests.length === 1
				? { action: 'resume_upload', offset: 5 }
				: requests.length === 2
					? { offset: content.length }
					: requests.length === 3
						? { status: 'Processing' }
						: { action: 'delete_local', terminal_result: 'Ready' };
		return new Response(
			JSON.stringify({ message: { protocol_version: 1, ...message } }),
			{ status: 200, headers: { 'Content-Type': 'application/json' } },
		);
	});
	vi.stubGlobal('fetch', fetch);

	const progress = vi.fn(async () => undefined);
	await new CallbackClient({
		origin: 'https://site.test',
		site: 'site.test',
		secret: 's'.repeat(32),
		dataRoot: root,
		sleep: async () => undefined,
	}).upload(job, progress);

	expect(requests).toHaveLength(4);
	expect(
		requests.every((request) => !request.url.includes('recorder_stopped')),
	).toBe(true);
	const uploadedBody = requests[1]?.init.body;
	if (!(uploadedBody instanceof Uint8Array))
		throw new Error('expected a binary resumed upload');
	expect(Buffer.from(uploadedBody)).toEqual(content.subarray(5));
	expect(requests[2]?.url).toContain('recorder_complete_upload');
	expect(progress.mock.calls).toEqual([
		['cleanup_authorized', 'Ready'],
		['local_deleted', 'Ready'],
	]);
});

it('finishes authorized cleanup after restart without contacting Frappe', async () => {
	const root = join(tmpdir(), `callback-client-${crypto.randomUUID()}`);
	roots.push(root);
	const directory = safeJobDirectory(root, 'job');
	await mkdir(directory, { recursive: true });
	await writeFile(join(directory, 'recording.mp4'), 'artifact');
	const fetch = vi.fn();
	vi.stubGlobal('fetch', fetch);
	const progress = vi.fn(async () => undefined);

	await new CallbackClient({
		origin: 'https://site.test',
		site: 'site.test',
		secret: 's'.repeat(32),
		dataRoot: root,
	}).upload(
		fromPartial<JobRecord>({
			job: 'job',
			cleanup_authorized_at: '2026-01-01T00:02:00.000Z',
			cleanup_result: 'Partial',
		}),
		progress,
	);

	expect(fetch).not.toHaveBeenCalled();
	expect(progress).toHaveBeenCalledWith('local_deleted', 'Partial');
	await expect(stat(directory)).rejects.toThrow();
});
