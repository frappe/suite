import WebSocket from 'ws';
import { LEGACY_VOCABULARY_VERSION, type SpeechScope } from '../speechHints';
import { loggers } from '../utils/logger';
import type { SttDiagnostics } from './SttDiagnostics';

export interface SttStreamMetadata {
	sessionId: string;
	sampleRate: number;
	language?: string;
	getNames?: () => string[];
	getSpeechContext?: () => SpeechScope | undefined;
	diagnostics?: SttDiagnostics;
}

export interface SttTranscriptEvent {
	text: string;
	isFinal: boolean;
	durationMs: number;
	sequence: number;
}

export interface ISttStream {
	sendAudio(frame: Buffer): boolean;
	markFinal(durationMs: number): void;
	onUnexpectedClose(listener: () => void): void;
	close(): Promise<void>;
}

export interface ISttClient {
	createStream(
		metadata: SttStreamMetadata,
		onTranscript: (event: SttTranscriptEvent) => void,
	): Promise<ISttStream>;
	isAvailable(): boolean;
	onAvailable(listener: () => void): void;
	destroy?(): void;
}

export const MAX_STT_UTTERANCE_MS = 15_000;
export class SttCapacityError extends Error {}
const MAX_WEBSOCKET_BUFFERED_BYTES = 1024 * 1024;
const MAX_PENDING_COMMITS = 8;
const HEALTH_CHECK_TIMEOUT_MS = 5000;
const STT_KEEPALIVE_INTERVAL_MS = 15_000;

interface RealtimeTranscriptionConfig {
	model?: string;
	language?: string;
	names: string[];
	vocabulary_version?: string;
	title?: string;
}

type RealtimeClientEvent =
	| { type: 'input_audio_buffer.append'; audio: string }
	| { type: 'input_audio_buffer.commit' | 'session.ping' }
	| {
			type: 'session.update';
			session: {
				type: 'transcription';
				audio: {
					input: {
						format: { type: 'audio/pcm'; rate: number };
						transcription: RealtimeTranscriptionConfig;
						turn_detection: null;
					};
				};
			};
	  };

interface RealtimeServerMessage {
	type?: string;
	item_id?: string;
	delta?: string;
	transcript?: string;
	error?: { message?: string };
}

type RealtimeFields = Partial<
	Record<keyof RealtimeServerMessage | 'message', unknown>
>;

function isRecord(value: unknown): value is RealtimeFields {
	return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isRealtimeServerMessage(
	value: unknown,
): value is RealtimeServerMessage {
	if (!isRecord(value)) return false;
	for (const key of ['type', 'item_id', 'delta', 'transcript'] as const) {
		if (
			key in value &&
			typeof value[key] !== 'string' &&
			value[key] !== undefined
		)
			return false;
	}
	if ('error' in value && value.error !== undefined) {
		if (!isRecord(value.error)) return false;
		if (
			'message' in value.error &&
			value.error.message !== undefined &&
			typeof value.error.message !== 'string'
		)
			return false;
	}
	return true;
}

export class SttClient implements ISttClient {
	private serverUrl: string;
	private apiKey?: string;
	private model?: string;
	private available = false;
	private supportsSessionPing = false;
	private healthCheckInFlight = false;
	private healthCheckTimer: NodeJS.Timeout | null = null;
	private healthCheckController: AbortController | null = null;
	private availableListeners = new Set<() => void>();
	private readonly healthCheckIntervalMs = 10_000;
	private destroyed = false;

	constructor(serverUrl: string, apiKey?: string, model?: string) {
		this.serverUrl = serverUrl.replace(/\/$/, '');
		this.apiKey = apiKey?.trim() || undefined;
		this.model = model?.trim() || undefined;
		this.checkHealth();
		this.startHealthCheckLoop();
	}

	private startHealthCheckLoop(): void {
		this.healthCheckTimer = setInterval(() => {
			this.checkHealth();
		}, this.healthCheckIntervalMs);
	}

	private checkHealth(): void {
		if (this.destroyed || this.healthCheckInFlight) return;
		this.healthCheckInFlight = true;
		const controller = new AbortController();
		this.healthCheckController = controller;
		const timeout = setTimeout(
			() => controller.abort(),
			HEALTH_CHECK_TIMEOUT_MS,
		);
		const base = this.model
			? this.serverUrl.replace(/\/v1$/, '')
			: this.serverUrl;
		const healthUrl = this.model ? `${base}/v1/models` : `${base}/health`;
		fetch(healthUrl, {
			headers: this.authHeaders(),
			signal: controller.signal,
		})
			.then(async (res) => {
				if (this.destroyed) return;
				let healthy = !this.model && res.ok;
				let parseFailed = false;
				if (res.ok && this.model) {
					try {
						const body: unknown = await res.json();
						if (this.destroyed) return;
						if (
							typeof body === 'object' &&
							body !== null &&
							'data' in body &&
							Array.isArray(body.data)
						) {
							healthy = body.data.some(
								(entry) =>
									typeof entry === 'object' &&
									entry !== null &&
									'id' in entry &&
									entry.id === this.model,
							);
						}
					} catch {
						if (this.destroyed) return;
						parseFailed = true;
						healthy = false;
					}
				}
				if (healthy) {
					this.supportsSessionPing =
						res.headers?.get('X-STT-Session-Ping') === '1';
					const recovered = !this.available;
					this.available = true;
					loggers.stt.info('STT server reachable at %s', this.serverUrl);
					if (recovered) {
						for (const listener of this.availableListeners) listener();
					}
				} else {
					this.available = false;
					if (parseFailed) {
						loggers.stt.warn(
							'STT health check returned invalid JSON from %s',
							healthUrl,
						);
					} else if (res.ok && this.model) {
						loggers.stt.warn(
							'STT model %s not listed by %s',
							this.model,
							healthUrl,
						);
					} else {
						loggers.stt.warn(
							'STT server health check failed (status %d)',
							res.status,
						);
					}
				}
			})
			.catch((err) => {
				if (this.destroyed) return;
				this.available = false;
				loggers.stt.debug(
					'STT server unreachable at %s: %s',
					this.serverUrl,
					err.message,
				);
			})
			.finally(() => {
				clearTimeout(timeout);
				if (this.healthCheckController === controller) {
					this.healthCheckController = null;
				}
				this.healthCheckInFlight = false;
			});
	}

	destroy(): void {
		this.destroyed = true;
		if (this.healthCheckTimer) clearInterval(this.healthCheckTimer);
		this.healthCheckTimer = null;
		this.healthCheckController?.abort();
		this.healthCheckController = null;
		this.available = false;
		this.availableListeners.clear();
	}

	isAvailable(): boolean {
		return this.available;
	}

	onAvailable(listener: () => void): void {
		this.availableListeners.add(listener);
	}

	async createStream(
		metadata: SttStreamMetadata,
		onTranscript: (event: SttTranscriptEvent) => void,
	): Promise<ISttStream> {
		const socket = new WebSocket(this.getStreamUrl(), {
			headers: this.authHeaders(),
		});
		const stream = new SttStream(
			socket,
			metadata,
			onTranscript,
			this.supportsSessionPing,
			this.model,
		);
		try {
			await stream.connect();
			return stream;
		} catch (error) {
			if (!(error instanceof SttCapacityError)) this.available = false;
			await stream.close();
			throw error;
		}
	}

	private authHeaders(): Record<string, string> {
		return this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {};
	}

	private getStreamUrl(): string {
		const base = this.model
			? this.serverUrl.replace(/\/v1$/, '')
			: this.serverUrl;
		const wsBase = base.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:');
		if (this.model) {
			return `${wsBase}/v1/realtime?intent=transcription&model=${encodeURIComponent(this.model)}`;
		}
		return `${wsBase}/v1/realtime`;
	}
}

class SttStream implements ISttStream {
	private lastNames = '';
	private sequence = 0;
	private bufferedBytes = 0;
	private pendingCommits = 0;
	private pendingDurations: number[] = [];
	private durationByItem = new Map<string, number>();
	private textByItem = new Map<string, string>();
	private pendingWaiters = new Set<() => void>();
	private readyResolve: (() => void) | null = null;
	private readyReject: ((error: Error) => void) | null = null;
	private ready = false;
	private closeRequested = false;
	private keepaliveTimer: NodeJS.Timeout | null = null;
	private unexpectedlyClosed = false;
	private unexpectedCloseDelivered = false;
	private unexpectedCloseListener: (() => void) | null = null;

	constructor(
		private socket: WebSocket,
		private metadata: SttStreamMetadata,
		private onTranscript: (event: SttTranscriptEvent) => void,
		private supportsSessionPing: boolean,
		private model?: string,
	) {
		this.socket.on('message', (data) => this.handleMessage(data.toString()));
		this.socket.on('error', (error) => this.readyReject?.(error));
		this.socket.on('close', (code, reason) => {
			this.stopKeepalive();
			const wasReady = this.ready;
			this.ready = false;
			const message = `STT stream closed before setup (${code}: ${reason.toString()})`;
			this.readyReject?.(
				code === 1013 && reason.toString() === 'STT stream capacity reached'
					? new SttCapacityError(message)
					: new Error(message),
			);
			this.resolvePendingWaiters();
			if (wasReady && !this.closeRequested) {
				this.unexpectedlyClosed = true;
				this.deliverUnexpectedClose();
			}
			loggers.stt.debug(
				'STT stream closed for %s (code=%d, reason=%s)',
				this.metadata.sessionId,
				code,
				reason.toString(),
			);
		});
	}

	connect(): Promise<void> {
		return new Promise((resolve, reject) => {
			const timer = setTimeout(
				() => reject(new Error('Timed out configuring STT Realtime session')),
				5000,
			);
			this.readyResolve = () => {
				clearTimeout(timer);
				this.ready = true;
				resolve();
			};
			this.readyReject = (error) => {
				clearTimeout(timer);
				reject(error);
			};
		});
	}

	sendAudio(frame: Buffer): boolean {
		if (!this.ready || this.socket.readyState !== WebSocket.OPEN) return false;
		if (this.bufferedBytes === 0) {
			const names = this.metadata.getNames?.() ?? [];
			const key = JSON.stringify(names);
			if (key !== this.lastNames) {
				this.lastNames = key;
				this.sendSessionUpdate(names);
			}
		}
		const maxUtteranceBytes =
			(this.metadata.sampleRate * 2 * MAX_STT_UTTERANCE_MS) / 1000;
		if (this.bufferedBytes + frame.length > maxUtteranceBytes) {
			this.fail(
				new Error(`STT utterance exceeded ${MAX_STT_UTTERANCE_MS} ms limit`),
			);
			return false;
		}
		if (
			!this.sendEvent({
				type: 'input_audio_buffer.append',
				audio: frame.toString('base64'),
			})
		)
			return false;
		this.metadata.diagnostics?.pcm('stt-sent', frame);
		this.bufferedBytes += frame.length;
		return true;
	}

	markFinal(durationMs: number): void {
		if (
			!this.ready ||
			this.socket.readyState !== WebSocket.OPEN ||
			this.bufferedBytes === 0
		)
			return;
		if (this.pendingCommits >= MAX_PENDING_COMMITS) {
			this.fail(
				new Error('STT server is not acknowledging committed utterances'),
			);
			return;
		}
		if (this.sendEvent({ type: 'input_audio_buffer.commit' })) {
			this.metadata.diagnostics?.commit();
			this.pendingDurations.push(durationMs);
			this.pendingCommits++;
			this.bufferedBytes = 0;
		}
	}

	onUnexpectedClose(listener: () => void): void {
		this.unexpectedCloseListener = listener;
		this.deliverUnexpectedClose();
	}

	async close(): Promise<void> {
		this.closeRequested = true;
		this.stopKeepalive();
		if (this.isSocketClosed()) return;
		await this.waitForPendingCommits();
		if (this.isSocketClosed()) return;
		await new Promise<void>((resolve) => {
			this.socket.once('close', () => resolve());
			this.socket.close();
		});
	}

	private handleMessage(raw: string): void {
		let message: RealtimeServerMessage;
		try {
			const candidate: unknown = JSON.parse(raw);
			if (!isRealtimeServerMessage(candidate))
				throw new Error('invalid STT Realtime message');
			message = candidate;
		} catch {
			loggers.stt.warn('Dropping malformed STT Realtime message');
			return;
		}

		if (
			message.type === 'input_audio_buffer.committed' ||
			(typeof message.type === 'string' &&
				message.type.startsWith('conversation.item.input_audio_transcription.'))
		) {
			this.metadata.diagnostics?.event('stt.received', {
				eventType: message.type,
				itemId: message.item_id,
				delta: message.delta,
				transcript: message.transcript,
			});
		}

		if (message.type === 'session.created') {
			const names = this.metadata.getNames?.() ?? [];
			this.lastNames = JSON.stringify(names);
			this.sendSessionUpdate(names);
			return;
		}
		if (message.type === 'session.updated') {
			this.readyResolve?.();
			this.readyResolve = null;
			this.readyReject = null;
			if (this.supportsSessionPing && !this.keepaliveTimer) {
				this.keepaliveTimer = setInterval(
					() => this.sendEvent({ type: 'session.ping' }),
					STT_KEEPALIVE_INTERVAL_MS,
				);
				this.keepaliveTimer.unref();
			}
			return;
		}
		if (message.type === 'error') {
			const error = new Error(message.error?.message || 'STT Realtime error');
			if (!this.ready) this.readyReject?.(error);
			else loggers.stt.warn('%s', error.message);
			return;
		}

		const itemId = message.item_id;
		if (!itemId) return;
		if (message.type === 'input_audio_buffer.committed') {
			this.durationByItem.set(itemId, this.pendingDurations.shift() || 0);
			return;
		}
		if (message.type === 'conversation.item.input_audio_transcription.delta') {
			const text = `${this.textByItem.get(itemId) || ''}${message.delta || ''}`;
			this.textByItem.set(itemId, text);
			if (text.trim())
				this.emitTranscript(
					text.trim(),
					false,
					this.durationByItem.get(itemId) || 0,
				);
			return;
		}
		if (
			message.type === 'conversation.item.input_audio_transcription.completed'
		) {
			this.emitTranscript(
				(message.transcript ?? this.textByItem.get(itemId) ?? '').trim(),
				true,
				this.durationByItem.get(itemId) || 0,
			);
			this.finishItem(itemId);
			return;
		}
		if (message.type === 'conversation.item.input_audio_transcription.failed') {
			loggers.stt.warn(
				'STT transcription failed for item %s: %s',
				itemId,
				message.error?.message || 'unknown',
			);
			this.finishItem(itemId);
		}
	}

	private sendSessionUpdate(names: string[]): void {
		const model = this.model
			? undefined
			: process.env.NEMOTRON_MODEL || 'nemotron-3.5-asr-streaming-0.6b';
		const language = this.model
			? this.metadata.language
			: this.metadata.language || 'en-US';
		const transcription: RealtimeTranscriptionConfig = {
			names,
			...(this.metadata.getSpeechContext?.() ?? {
				vocabulary_version: LEGACY_VOCABULARY_VERSION,
				title: '',
			}),
		};
		if (model) transcription.model = model;
		if (language) transcription.language = language;
		if (
			this.sendEvent({
				type: 'session.update',
				session: {
					type: 'transcription',
					audio: {
						input: {
							format: { type: 'audio/pcm', rate: this.metadata.sampleRate },
							transcription,
							turn_detection: null,
						},
					},
				},
			})
		)
			this.metadata.diagnostics?.event('stt.session.update.sent', {
				model: model ?? this.model,
				language,
				sampleRate: this.metadata.sampleRate,
				names,
			});
	}

	private emitTranscript(
		text: string,
		isFinal: boolean,
		durationMs: number,
	): void {
		if (!text && !isFinal) return;
		this.metadata.diagnostics?.event('stt.emitted', {
			text,
			isFinal,
			durationMs,
		});
		this.sequence++;
		this.onTranscript({ text, isFinal, durationMs, sequence: this.sequence });
	}

	private finishItem(itemId: string): void {
		this.durationByItem.delete(itemId);
		this.textByItem.delete(itemId);
		this.pendingCommits = Math.max(0, this.pendingCommits - 1);
		if (this.pendingCommits === 0) this.resolvePendingWaiters();
	}

	private sendEvent(event: RealtimeClientEvent): boolean {
		if (this.socket.readyState !== WebSocket.OPEN) return false;
		const payload = JSON.stringify(event);
		if (
			this.socket.bufferedAmount + Buffer.byteLength(payload) >
			MAX_WEBSOCKET_BUFFERED_BYTES
		) {
			this.fail(new Error('STT WebSocket outbound buffer limit exceeded'));
			return false;
		}
		this.socket.send(payload);
		return true;
	}

	private fail(error: Error): void {
		if (this.closeRequested || this.unexpectedlyClosed) return;
		this.stopKeepalive();
		loggers.stt.warn('%s', error.message);
		this.ready = false;
		this.unexpectedlyClosed = true;
		this.resolvePendingWaiters();
		this.deliverUnexpectedClose();
		this.socket.terminate();
	}

	private stopKeepalive(): void {
		if (this.keepaliveTimer) clearInterval(this.keepaliveTimer);
		this.keepaliveTimer = null;
	}

	private isSocketClosed(): boolean {
		return this.socket.readyState === WebSocket.CLOSED;
	}

	private deliverUnexpectedClose(): void {
		if (
			!this.unexpectedlyClosed ||
			this.unexpectedCloseDelivered ||
			!this.unexpectedCloseListener
		)
			return;
		this.unexpectedCloseDelivered = true;
		this.unexpectedCloseListener();
	}

	private waitForPendingCommits(): Promise<void> {
		if (this.pendingCommits === 0) return Promise.resolve();
		return new Promise((resolve) => {
			const done = () => {
				clearTimeout(timer);
				this.pendingWaiters.delete(done);
				resolve();
			};
			const timer = setTimeout(done, 15_000);
			this.pendingWaiters.add(done);
		});
	}

	private resolvePendingWaiters(): void {
		for (const resolve of [...this.pendingWaiters]) resolve();
	}
}

export class MockSttClient implements ISttClient {
	isAvailable(): boolean {
		return true;
	}

	onAvailable(_listener: () => void): void {}

	async createStream(
		metadata: SttStreamMetadata,
		onTranscript: (event: SttTranscriptEvent) => void,
	): Promise<ISttStream> {
		return new MockSttStream(metadata, onTranscript);
	}
}

class MockSttStream implements ISttStream {
	private bytes = 0;
	private sequence = 0;

	constructor(
		private metadata: SttStreamMetadata,
		private onTranscript: (event: SttTranscriptEvent) => void,
	) {}

	sendAudio(frame: Buffer): boolean {
		this.bytes += frame.length;
		return true;
	}

	markFinal(durationMs: number): void {
		if (this.bytes === 0) return;
		this.sequence++;
		const seconds = this.bytes / 2 / this.metadata.sampleRate;
		loggers.stt.info(
			'[MockSTT] Would transcribe %d bytes (~%ds audio) for session %s',
			this.bytes,
			seconds.toFixed(1),
			this.metadata.sessionId,
		);
		this.onTranscript({
			text: `[Mock #${this.sequence}: ~${seconds.toFixed(1)}s]`,
			isFinal: true,
			durationMs,
			sequence: this.sequence,
		});
		this.bytes = 0;
	}

	onUnexpectedClose(_listener: () => void): void {}

	async close(): Promise<void> {
		this.bytes = 0;
	}
}
