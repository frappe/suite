import { type ChildProcess, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
	Consumer,
	PlainTransport,
	Producer,
	Router,
	RtpCapabilities,
} from 'mediasoup/types';
import type { SpeechScope } from '../speechHints';
import { loggers } from '../utils/logger';
import {
	createSpeechDetector,
	SILERO_REVISION,
	SILERO_SHA256,
	type SpeechDetector,
} from './SpeechDetector';
import {
	type ISttClient,
	type ISttStream,
	MAX_STT_UTTERANCE_MS,
} from './SttClient';
import { SttDiagnostics } from './SttDiagnostics';

interface AudioIngesterOptions {
	onPcm?: (pcm: Buffer) => void;
	onReady?: () => void;
	speechDetector?: SpeechDetector;
	roomId: string;
	participantId: string;
	producer: Producer;
	router: Router;
	sttClient: ISttClient;
	getNames?: () => string[];
	getSpeechContext?: () => SpeechScope | undefined;
	onAudioSent?: (seconds: number) => void;
	onUnexpectedStreamClose: () => void;
	onTranscript: (text: string, isFinal: boolean, durationMs: number) => void;
}

const SAMPLE_RATE = 24000;
const BYTES_PER_SAMPLE = 2;
const OUTPUT_CHANNELS = 1;

const VAD_CHECK_MS = 32;
const BYTES_PER_MS = (SAMPLE_RATE * BYTES_PER_SAMPLE) / 1000;
const BYTES_PER_CHECK = BYTES_PER_MS * VAD_CHECK_MS;
const MAX_UTTERANCE_BYTES = BYTES_PER_MS * MAX_STT_UTTERANCE_MS;
const DEFAULT_PRE_ROLL_MS = 2000;
const PRE_ROLL_LEAD_IN_MS = 256;
const PRE_ROLL_LEAD_IN_CHECKS = Math.max(
	1,
	Math.ceil(PRE_ROLL_LEAD_IN_MS / VAD_CHECK_MS),
);
const PRE_ROLL_ACTIVITY_PROBABILITY = 0.03;
const SILENCE_MS = Math.max(
	VAD_CHECK_MS,
	Number.parseInt(process.env.STT_SILENCE_MS || '500', 10),
);
const MIN_SPEECH_MS = Math.max(
	VAD_CHECK_MS,
	Number.parseInt(process.env.STT_MIN_SPEECH_MS || '600', 10),
);
const MIN_TAIL_MS = Math.max(
	VAD_CHECK_MS,
	Number.parseInt(process.env.STT_MIN_TAIL_MS || '200', 10),
);
const SHORT_UTTERANCE_SILENCE_MS = Math.max(
	SILENCE_MS,
	Number.parseInt(process.env.STT_SHORT_UTTERANCE_SILENCE_MS || '700', 10),
);
const SILENCE_CHECKS_TO_FLUSH = Math.max(
	1,
	Math.ceil(SILENCE_MS / VAD_CHECK_MS),
);
const MIN_SPEECH_CHECKS = Math.max(1, Math.ceil(MIN_SPEECH_MS / VAD_CHECK_MS));
const MIN_TAIL_CHECKS = Math.max(1, Math.ceil(MIN_TAIL_MS / VAD_CHECK_MS));
const MIN_TAIL_BYTES = BYTES_PER_MS * MIN_TAIL_MS;
const SHORT_UTTERANCE_SILENCE_CHECKS = Math.max(
	SILENCE_CHECKS_TO_FLUSH,
	Math.ceil(SHORT_UTTERANCE_SILENCE_MS / VAD_CHECK_MS),
);
const MAX_CONFIGURED_PRE_ROLL_MS = MAX_STT_UTTERANCE_MS - 100;

interface PreRollEntry {
	frame: Buffer;
	probability?: number;
}

export class AudioIngester {
	private readonly onPcm?: (pcm: Buffer) => void;
	private readonly onReady?: () => void;
	private ready = false;
	private roomId: string;
	private participantId: string;
	private producer: Producer;
	private router: Router;
	private sttClient: ISttClient;
	private getNames?: () => string[];
	private getSpeechContext?: () => SpeechScope | undefined;
	private onAudioSent?: (seconds: number) => void;
	private sttStream: ISttStream | null = null;
	private sessionId = randomUUID();
	private onUnexpectedStreamClose: () => void;
	private onTranscript: (
		text: string,
		isFinal: boolean,
		durationMs: number,
	) => void;

	private plainTransport: PlainTransport | null = null;
	private consumer: Consumer | null = null;
	private ffmpeg: ChildProcess | null = null;
	private drainingFfmpeg: ChildProcess | null = null;
	private ffmpegPort = 0;
	private sdpPath = '';
	private running = false;

	private vadQueue: Buffer[] = [];
	private vadQueueBytes = 0;
	private speechCheckCount = 0;
	private silenceCheckCount = 0;
	private isInSpeech = false;
	private vadTimer: NodeJS.Timeout | null = null;
	private vadLoopActive = false;
	private vadInFlight = false;
	private vadDrainRequested = false;
	private streamedBytes = 0;
	private pendingSpeechFrames: Buffer[] = [];
	private pendingSpeechBytes = 0;
	private preRollFrames: PreRollEntry[] = [];
	private failureNotified = false;
	private diagnostics: SttDiagnostics | undefined;
	private diagnosticsTimer: NodeJS.Timeout | null = null;
	private lastDecodedAudioAt: number | null = null;
	private speechDetector: SpeechDetector | undefined;
	private vadGeneration = 0;
	private closingTranscriptGeneration: number | null = null;
	private stopping: Promise<void> | null = null;
	private readonly configuredPreRollChecks: number | undefined;

	constructor(options: AudioIngesterOptions) {
		this.onPcm = options.onPcm;
		this.onReady = options.onReady;
		this.speechDetector = options.speechDetector;
		const configuredPreRoll = process.env.STT_PRE_ROLL_MS;
		if (configuredPreRoll !== undefined) {
			const milliseconds = Number(configuredPreRoll);
			if (
				!configuredPreRoll.trim() ||
				!Number.isFinite(milliseconds) ||
				milliseconds < 0 ||
				milliseconds > MAX_CONFIGURED_PRE_ROLL_MS
			)
				throw new Error('STT_PRE_ROLL_MS must be between 0 and 14900');
			this.configuredPreRollChecks = Math.ceil(milliseconds / VAD_CHECK_MS);
		}
		this.roomId = options.roomId;
		this.participantId = options.participantId;
		this.producer = options.producer;
		this.router = options.router;
		this.sttClient = options.sttClient;
		this.getNames = options.getNames;
		this.getSpeechContext = options.getSpeechContext;
		this.onAudioSent = options.onAudioSent;
		this.onUnexpectedStreamClose = options.onUnexpectedStreamClose;
		this.onTranscript = options.onTranscript;
	}

	private get preRollChecks(): number {
		return (
			this.configuredPreRollChecks ??
			Math.ceil(DEFAULT_PRE_ROLL_MS / VAD_CHECK_MS)
		);
	}

	hasRealtimeStream(): boolean {
		return this.sttStream !== null;
	}

	async start(): Promise<void> {
		if (this.running) return;
		if (this.stopping) await this.stopping;
		if (this.running) return;
		const generation = ++this.vadGeneration;
		this.running = true;
		this.failureNotified = false;
		this.ready = false;
		this.lastDecodedAudioAt = null;
		this.diagnostics = SttDiagnostics.create({
			roomId: this.roomId,
			participantId: this.participantId,
			producerId: this.producer.id,
			sessionId: this.sessionId,
		});

		try {
			const detector = this.onPcm
				? undefined
				: (this.speechDetector ?? (await createSpeechDetector()));
			if (generation !== this.vadGeneration || !this.running) return;
			this.speechDetector = detector;
			detector?.reset();
			this.diagnostics?.event('vad.configuration', {
				mode: this.speechDetector?.mode,
				preRollMs: this.preRollChecks * VAD_CHECK_MS,
				revision:
					this.speechDetector?.mode === 'silero' ? SILERO_REVISION : undefined,
				sha256:
					this.speechDetector?.mode === 'silero' ? SILERO_SHA256 : undefined,
			});
			if (!this.running || generation !== this.vadGeneration) {
				if (!this.running) await this.stop();
				return;
			}
			await this.setupPlainTransport(generation);
			if (!this.running || generation !== this.vadGeneration) {
				if (!this.running) await this.stop();
				return;
			}
			await this.createConsumer(generation);
			if (!this.running || generation !== this.vadGeneration) {
				if (!this.running) await this.stop();
				return;
			}
			await this.startFfmpeg(generation);
			if (!this.running || generation !== this.vadGeneration) {
				if (!this.running) await this.stop();
				return;
			}
			await this.plainTransport!.connect({
				ip: '127.0.0.1',
				port: this.ffmpegPort,
			});
			if (!this.running || generation !== this.vadGeneration) {
				if (!this.running) await this.stop();
				return;
			}
			if (this.onPcm) return;
			const stream = await this.sttClient.createStream(
				{
					sessionId: this.sessionId,
					sampleRate: SAMPLE_RATE,
					language: process.env.STT_LANGUAGE?.trim() || undefined,
					getNames: this.getNames,
					getSpeechContext: this.getSpeechContext,
					diagnostics: this.diagnostics,
				},
				(event) => {
					if (
						generation === this.vadGeneration ||
						generation === this.closingTranscriptGeneration
					)
						this.onTranscript(event.text, event.isFinal, event.durationMs);
				},
			);
			if (!this.running || generation !== this.vadGeneration) {
				await stream.close();
				if (!this.running) await this.stop();
				return;
			}
			this.sttStream = stream;
			stream.onUnexpectedClose(() => {
				if (!this.running || this.sttStream !== stream) return;
				this.notifyFailure();
			});
			if (!this.running || this.sttStream !== stream) return;
			this.startVadLoop();
			this.startDiagnosticStats();

			loggers.stt.info(
				'AudioIngester started for %s in room %s (producer %s, session %s, ffmpeg port %d, vad=%s, preRollMs=%d)',
				this.participantId,
				this.roomId,
				this.producer.id,
				this.sessionId,
				this.ffmpegPort,
				this.speechDetector?.mode,
				this.preRollChecks * VAD_CHECK_MS,
			);
		} catch (error) {
			if (generation !== this.vadGeneration) return;
			await this.stop();
			loggers.stt.error(
				'Failed to start AudioIngester for %s: %s',
				this.participantId,
				error instanceof Error ? error.message : String(error),
			);
			throw error;
		}
	}

	async stop(): Promise<void> {
		if (this.stopping) return this.stopping;
		const stopping = this.stopResources();
		this.stopping = stopping;
		try {
			await stopping;
		} finally {
			if (this.stopping === stopping) this.stopping = null;
		}
	}

	private async stopResources(): Promise<void> {
		this.closingTranscriptGeneration = this.sttStream
			? this.vadGeneration
			: null;
		this.drainingFfmpeg = this.onPcm ? this.ffmpeg : null;
		this.running = false;
		this.vadLoopActive = false;
		this.vadDrainRequested = false;
		this.vadGeneration++;
		this.speechDetector?.reset();
		if (this.diagnosticsTimer) clearTimeout(this.diagnosticsTimer);
		this.diagnosticsTimer = null;
		this.lastDecodedAudioAt = null;

		if (this.vadTimer) {
			clearTimeout(this.vadTimer);
			this.vadTimer = null;
		}

		if (this.streamedBytes > 0 && this.speechCheckCount >= MIN_TAIL_CHECKS) {
			this.markFinal();
		}

		this.resetVadState();
		this.vadQueue = [];
		this.vadQueueBytes = 0;
		const stream = this.sttStream;
		this.sttStream = null;
		try {
			if (stream) await stream.close();
		} finally {
			this.closingTranscriptGeneration = null;
		}
		void this.diagnostics?.close();

		const consumer = this.consumer;
		this.consumer = null;
		if (consumer) {
			try {
				consumer.close();
			} catch {}
		}
		const plainTransport = this.plainTransport;
		this.plainTransport = null;
		if (plainTransport) {
			try {
				plainTransport.close();
			} catch {}
		}
		const ffmpeg = this.ffmpeg;
		this.ffmpeg = null;
		if (ffmpeg && !ffmpeg.killed) {
			const drained =
				this.onPcm && ffmpeg.pid
					? new Promise<void>((resolve) => {
							const timeout = setTimeout(resolve, 1200);
							ffmpeg.once('close', () => {
								clearTimeout(timeout);
								resolve();
							});
						})
					: Promise.resolve();
			ffmpeg.kill('SIGTERM');
			setTimeout(() => {
				if (ffmpeg.exitCode === null && ffmpeg.signalCode === null) {
					ffmpeg.kill('SIGKILL');
				}
			}, 1000);
			await drained;
		}
		this.drainingFfmpeg = null;
		const sdpPath = this.sdpPath;
		this.sdpPath = '';
		if (sdpPath) {
			try {
				fs.unlinkSync(sdpPath);
			} catch {}
		}

		loggers.stt.info('AudioIngester stopped for %s', this.participantId);
	}

	private async setupPlainTransport(generation: number): Promise<void> {
		const transport = await this.router.createPlainTransport({
			listenInfo: { protocol: 'udp', ip: '127.0.0.1' },
			rtcpMux: true,
			comedia: false,
		});
		if (!this.running || generation !== this.vadGeneration) {
			transport.close();
			return;
		}
		this.plainTransport = transport;
	}

	private async createConsumer(generation: number): Promise<void> {
		const rtpCapabilities: RtpCapabilities = {
			codecs: [
				{
					mimeType: 'audio/opus',
					kind: 'audio',
					preferredPayloadType: 111,
					clockRate: 48000,
					channels: 2,
					parameters: {},
					rtcpFeedback: [],
				},
			],
			headerExtensions: [],
		};

		const consumer = await this.plainTransport!.consume({
			producerId: this.producer.id,
			rtpCapabilities,
		});
		if (!this.running || generation !== this.vadGeneration) {
			consumer.close();
			return;
		}
		this.consumer = consumer;
	}

	private async startFfmpeg(generation: number): Promise<void> {
		const port = await this.findAvailablePort();
		if (!this.running || generation !== this.vadGeneration) return;
		this.ffmpegPort = port;
		const payloadType =
			this.consumer?.rtpParameters?.codecs?.[0]?.payloadType ?? 111;

		this.sdpPath = path.join(
			os.tmpdir(),
			`stt_${this.roomId}_${this.participantId}_${Date.now()}.sdp`,
		);
		fs.writeFileSync(this.sdpPath, this.buildSdp(this.ffmpegPort, payloadType));

		const args = [
			'-protocol_whitelist',
			'file,crypto,udp,rtp',
			'-listen_timeout',
			'-1',
			'-i',
			this.sdpPath,
			'-f',
			's16le',
			'-ar',
			String(SAMPLE_RATE),
			'-ac',
			String(OUTPUT_CHANNELS),
			'pipe:1',
		];

		const ffmpeg = spawn('ffmpeg', args, {
			stdio: ['ignore', 'pipe', 'pipe'],
		});

		this.ffmpeg = ffmpeg;
		ffmpeg.stdout!.on('data', (data: Buffer) => {
			if (
				(this.running &&
					this.ffmpeg === ffmpeg &&
					generation === this.vadGeneration) ||
				this.drainingFfmpeg === ffmpeg
			)
				this.handleDecodedAudio(data);
		});

		ffmpeg.stderr!.on('data', (data: Buffer) => {
			const msg = data.toString().trim();
			if (msg && process.env.SFU_LOG_LEVEL === 'debug') {
				loggers.stt.debug('ffmpeg: %s', msg.slice(0, 200));
			}
		});

		this.watchFfmpeg(ffmpeg);
	}

	private handleDecodedAudio(data: Buffer): void {
		if (!data.length) return;
		if (this.onPcm) {
			this.onPcm(data);
			return;
		}
		this.lastDecodedAudioAt = performance.now();
		this.diagnostics?.pcm('before-vad', data);
		if (this.vadQueueBytes + data.length > MAX_UTTERANCE_BYTES) {
			this.notifyFailure();
			return;
		}
		this.vadQueue.push(data);
		this.vadQueueBytes += data.length;
		if (this.vadLoopActive && this.vadQueueBytes >= BYTES_PER_CHECK) {
			this.scheduleVadDrain();
		}
	}

	private watchFfmpeg(ffmpeg: ChildProcess): void {
		ffmpeg.on('error', (error) => {
			loggers.stt.error(
				'ffmpeg error for %s: %s',
				this.participantId,
				error.message,
			);
			if (this.ffmpeg === ffmpeg) this.notifyFailure();
		});

		ffmpeg.on('exit', (code, signal) => {
			if (this.ffmpeg === ffmpeg && this.running) {
				loggers.stt.warn(
					'ffmpeg exited unexpectedly (code=%s, signal=%s, producerPaused=%s, decodedAudioIdleMs=%s) for %s',
					code,
					signal,
					this.producer.paused,
					this.lastDecodedAudioAt === null
						? null
						: Math.round(performance.now() - this.lastDecodedAudioAt),
					this.participantId,
				);
				this.notifyFailure();
			}
		});
	}

	private startDiagnosticStats(): void {
		const capture = this.diagnostics;
		if (!capture) return;
		const sample = async () => {
			if (!this.running || !capture.isCapturing()) return;
			await capture.rtpStats(this.producer, this.consumer).catch(() => {});
			if (this.running && capture.isCapturing()) {
				this.diagnosticsTimer = setTimeout(() => {
					void sample();
				}, 2000);
				this.diagnosticsTimer.unref();
			}
		};
		void sample();
	}

	private startVadLoop(): void {
		this.vadLoopActive = true;
		this.scheduleVadDrain();
	}

	private scheduleVadDrain(): void {
		if (!this.running || !this.vadLoopActive) return;
		if (this.vadTimer) {
			clearTimeout(this.vadTimer);
			this.vadTimer = null;
		}
		if (this.vadInFlight) {
			this.vadDrainRequested = true;
			return;
		}
		const generation = this.vadGeneration;
		this.vadInFlight = true;
		const drain = async () => {
			try {
				do {
					this.vadDrainRequested = false;
					await this.runVadCheck();
				} while (
					this.running &&
					this.vadLoopActive &&
					generation === this.vadGeneration &&
					(this.vadDrainRequested || this.vadQueueBytes >= BYTES_PER_CHECK)
				);
			} catch (error) {
				if (!this.running || generation !== this.vadGeneration) return;
				this.vadLoopActive = false;
				this.vadDrainRequested = false;
				loggers.stt.error(
					'VAD check error: %s',
					error instanceof Error ? error.message : String(error),
				);
				this.notifyFailure();
				return;
			} finally {
				this.vadInFlight = false;
			}
			if (
				this.running &&
				this.vadLoopActive &&
				generation === this.vadGeneration
			) {
				this.scheduleIdleTimer(generation);
			}
		};
		void drain();
	}

	private scheduleIdleTimer(generation: number): void {
		if (this.vadTimer) {
			clearTimeout(this.vadTimer);
			this.vadTimer = null;
		}
		if (this.lastDecodedAudioAt === null) return;
		const idleTimeoutMs = this.currentIdleTimeoutMs();
		const remainingMs = Math.max(
			1,
			Math.ceil(idleTimeoutMs - (performance.now() - this.lastDecodedAudioAt)),
		);
		this.vadTimer = setTimeout(() => {
			this.vadTimer = null;
			if (
				this.running &&
				this.vadLoopActive &&
				generation === this.vadGeneration
			) {
				this.scheduleVadDrain();
			}
		}, remainingMs);
	}

	private currentIdleTimeoutMs(): number {
		return this.isInSpeech && this.speechCheckCount >= MIN_SPEECH_CHECKS
			? SILENCE_MS
			: SHORT_UTTERANCE_SILENCE_MS;
	}

	private selectPreRollFrames(): Buffer[] {
		const entries = this.preRollFrames;
		if (entries.length <= PRE_ROLL_LEAD_IN_CHECKS) {
			return entries.map((entry) => entry.frame);
		}
		let silentRun = 0;
		let earliestActive = entries.length;
		for (let index = entries.length - 1; index >= 0; index--) {
			const probability = entries[index].probability;
			if (
				probability === undefined ||
				probability >= PRE_ROLL_ACTIVITY_PROBABILITY
			) {
				earliestActive = index;
				silentRun = 0;
			} else {
				silentRun++;
				if (silentRun >= PRE_ROLL_LEAD_IN_CHECKS) break;
			}
		}
		const startIndex = Math.max(
			0,
			Math.min(
				earliestActive - PRE_ROLL_LEAD_IN_CHECKS,
				entries.length - PRE_ROLL_LEAD_IN_CHECKS,
			),
		);
		return entries.slice(startIndex).map((entry) => entry.frame);
	}

	private async runVadCheck(): Promise<void> {
		const generation = this.vadGeneration;
		const stream = this.sttStream;
		if (!this.speechDetector)
			throw new Error('Speech detector is not initialized');
		while (this.vadQueueBytes >= BYTES_PER_CHECK) {
			const frame = this.dequeueBytes(BYTES_PER_CHECK);
			const decision = await this.speechDetector.detect(frame);
			if (generation !== this.vadGeneration || stream !== this.sttStream)
				return;
			const isSpeech = decision.speech;
			if (
				stream &&
				!this.ready &&
				!this.failureNotified &&
				!this.producer.paused
			) {
				this.ready = true;
				this.onReady?.();
			}
			this.diagnostics?.event('vad.decision', {
				speech: isSpeech,
				probability: decision.probability,
			});

			if (isSpeech) {
				const wasInSpeech = this.isInSpeech;
				this.silenceCheckCount = 0;
				this.speechCheckCount++;
				this.isInSpeech = true;
				if (!wasInSpeech && this.preRollFrames.length > 0) {
					const selectedPreRoll = this.selectPreRollFrames();
					this.preRollFrames = [];
					const onsetChunk =
						selectedPreRoll.length > 0
							? Buffer.concat([...selectedPreRoll, frame])
							: frame;
					this.sendFrame(onsetChunk);
				} else {
					this.sendFrame(frame);
				}
			} else {
				this.silenceCheckCount++;
				if (this.isInSpeech) {
					this.sendFrame(frame);
				} else if (this.preRollChecks > 0) {
					this.preRollFrames.push({
						frame,
						probability: decision.probability,
					});
					if (this.preRollFrames.length > this.preRollChecks) {
						this.preRollFrames.shift();
					}
				}
			}

			if (this.shouldFlush()) {
				this.markFinal();
			}
			if (this.streamedBytes >= MAX_UTTERANCE_BYTES) this.markFinal();
		}
		await this.flushIdleUtterance(generation, stream);
	}

	private async flushIdleUtterance(
		generation: number,
		stream: ISttStream | null,
	): Promise<void> {
		if (
			this.lastDecodedAudioAt === null ||
			this.vadQueueBytes % BYTES_PER_SAMPLE !== 0
		)
			return;
		const idleTimeoutMs = this.currentIdleTimeoutMs();
		if (performance.now() - this.lastDecodedAudioAt < idleTimeoutMs) return;
		if (!this.isInSpeech) {
			this.resetVadState();
			this.vadQueue = [];
			this.vadQueueBytes = 0;
			this.lastDecodedAudioAt = null;
			this.speechDetector?.reset();
			return;
		}
		if (this.vadQueueBytes > 0) {
			const tail = this.dequeueBytes(this.vadQueueBytes);
			await this.speechDetector!.detect(tail);
			if (generation !== this.vadGeneration || stream !== this.sttStream)
				return;
			this.sendFrame(tail);
		}
		if (
			this.lastDecodedAudioAt === null ||
			this.vadQueueBytes > 0 ||
			performance.now() - this.lastDecodedAudioAt < idleTimeoutMs
		)
			return;
		if (this.streamedBytes < MIN_TAIL_BYTES) {
			this.diagnostics?.event('vad.idle-discard', {
				bytes: this.pendingSpeechBytes,
			});
			this.resetVadState();
			this.lastDecodedAudioAt = null;
			this.speechDetector?.reset();
			return;
		}
		this.diagnostics?.event('vad.idle-final', {
			idleMs: performance.now() - this.lastDecodedAudioAt,
		});
		this.markFinal();
		this.lastDecodedAudioAt = null;
		this.speechDetector?.reset();
	}

	private shouldFlush(): boolean {
		if (
			this.isInSpeech &&
			this.silenceCheckCount >= SILENCE_CHECKS_TO_FLUSH &&
			this.speechCheckCount >= MIN_SPEECH_CHECKS
		) {
			return true;
		}
		if (
			this.isInSpeech &&
			this.silenceCheckCount >= SHORT_UTTERANCE_SILENCE_CHECKS &&
			this.speechCheckCount >= MIN_TAIL_CHECKS
		) {
			return true;
		}
		return false;
	}

	private sendFrame(frame: Buffer): void {
		const stream = this.sttStream;
		if (!stream || !frame.length) return;
		if (
			this.streamedBytes > 0 &&
			this.streamedBytes + frame.length > MAX_UTTERANCE_BYTES
		) {
			const remaining = MAX_UTTERANCE_BYTES - this.streamedBytes;
			if (remaining > 0 && remaining % BYTES_PER_SAMPLE === 0) {
				const head = frame.subarray(0, remaining);
				if (stream.sendAudio(head)) {
					this.onAudioSent?.(head.length / BYTES_PER_SAMPLE / SAMPLE_RATE);
					this.streamedBytes += head.length;
				}
			}
			this.markFinal();
			const tail = remaining > 0 ? frame.subarray(remaining) : frame;
			if (tail.length > 0) {
				this.isInSpeech = true;
				this.speechCheckCount = 1;
				this.sendFrame(tail);
			}
			return;
		}
		this.pendingSpeechFrames.push(frame);
		this.pendingSpeechBytes += frame.length;
		if (this.streamedBytes === 0 && this.pendingSpeechBytes < MIN_TAIL_BYTES)
			return;
		const payload =
			this.pendingSpeechFrames.length === 1
				? this.pendingSpeechFrames[0]
				: Buffer.concat(this.pendingSpeechFrames);
		if (stream.sendAudio(payload)) {
			this.onAudioSent?.(payload.length / BYTES_PER_SAMPLE / SAMPLE_RATE);
			this.streamedBytes += payload.length;
		}
		this.pendingSpeechFrames = [];
		this.pendingSpeechBytes = 0;
	}

	private markFinal(): void {
		if (this.streamedBytes < MIN_TAIL_BYTES) {
			this.resetVadState();
			return;
		}
		const durationMs =
			(this.streamedBytes / BYTES_PER_SAMPLE / SAMPLE_RATE) * 1000;
		loggers.stt.debug(
			'Marking final %d ms (%d checks) for %s session %s',
			durationMs.toFixed(0),
			this.speechCheckCount,
			this.participantId,
			this.sessionId,
		);
		this.sttStream?.markFinal(durationMs);
		this.resetVadState();
	}

	private resetVadState(): void {
		this.speechCheckCount = 0;
		this.silenceCheckCount = 0;
		this.isInSpeech = false;
		this.streamedBytes = 0;
		this.pendingSpeechFrames = [];
		this.pendingSpeechBytes = 0;
		this.preRollFrames = [];
	}

	private notifyFailure(): void {
		if (!this.running || this.failureNotified) return;
		this.failureNotified = true;
		this.onUnexpectedStreamClose();
	}

	private dequeueBytes(n: number): Buffer {
		const out = Buffer.alloc(n);
		let written = 0;

		while (written < n && this.vadQueue.length > 0) {
			const head = this.vadQueue[0];
			const remaining = n - written;

			if (head.length <= remaining) {
				head.copy(out, written);
				written += head.length;
				this.vadQueue.shift();
				this.vadQueueBytes -= head.length;
			} else {
				head.copy(out, written, 0, remaining);
				this.vadQueue[0] = head.subarray(remaining);
				this.vadQueueBytes -= remaining;
				written += remaining;
			}
		}

		return out;
	}

	private buildSdp(port: number, payloadType: number): string {
		return [
			'v=0',
			'o=- 0 0 IN IP4 127.0.0.1',
			's=STT',
			'c=IN IP4 127.0.0.1',
			't=0 0',
			`m=audio ${port} RTP/AVP ${payloadType}`,
			`a=rtpmap:${payloadType} opus/48000/2`,
			'',
		].join('\n');
	}

	private findAvailablePort(): Promise<number> {
		return new Promise((resolve, reject) => {
			const socket = dgram.createSocket('udp4');
			socket.bind(0, '127.0.0.1', () => {
				const address = socket.address();
				socket.close(() => {
					resolve(address.port);
				});
			});
			socket.on('error', reject);
		});
	}
}
