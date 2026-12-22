import { loggers } from '../utils/logger';
import {
	type ISttClient,
	type ISttStream,
	MAX_STT_UTTERANCE_MS,
	type SttStreamMetadata,
	type SttTranscriptEvent,
} from './SttClient';

const DEFAULT_IDLE_TIMEOUT_MS = 30_000;
const MAX_WARM_IDLE_SLOTS = 1;
const FINAL_WAIT_TIMEOUT_MS = 5_000;
const FINAL_RESPONSE_TIMEOUT_MS = 15_000;

interface PoolSlot {
	stream: ISttStream;
	owner: PooledSttStream | null;
	idleTimer: NodeJS.Timeout | null;
	closed: boolean;
}

export class RoomSttPool implements ISttClient {
	private slots = new Set<PoolSlot>();
	private destroyed = false;

	constructor(
		private upstream: ISttClient,
		private idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS,
	) {}

	isAvailable(): boolean {
		return this.upstream.isAvailable();
	}

	onAvailable(listener: () => void): void {
		this.upstream.onAvailable(listener);
	}

	createStream(
		metadata: SttStreamMetadata,
		onTranscript: (event: SttTranscriptEvent) => void,
	): Promise<ISttStream> {
		return Promise.resolve(new PooledSttStream(this, metadata, onTranscript));
	}

	takeIdle(owner: PooledSttStream): PoolSlot | null {
		if (this.destroyed) return null;
		for (const slot of this.slots) {
			if (!slot.closed && slot.owner === null) {
				if (slot.idleTimer) {
					clearTimeout(slot.idleTimer);
					slot.idleTimer = null;
				}
				slot.owner = owner;
				return slot;
			}
		}
		return null;
	}

	async openSlot(
		owner: PooledSttStream,
		metadata: SttStreamMetadata,
	): Promise<PoolSlot> {
		let created: PoolSlot | null = null;
		const stream = await this.upstream.createStream(metadata, (event) => {
			if (created && !created.closed)
				created.owner?.handleTranscript(created, event);
		});
		if (this.destroyed || owner.isClosed()) {
			await stream.close().catch(() => {});
			throw new Error('STT room pool closed during connect');
		}
		const slot: PoolSlot = {
			stream,
			owner,
			idleTimer: null,
			closed: false,
		};
		created = slot;
		this.slots.add(slot);
		stream.onUnexpectedClose(() => {
			this.handleSlotUnexpectedClose(slot);
		});
		return slot;
	}

	release(slot: PoolSlot, dirty: boolean): void {
		if (slot.idleTimer) {
			clearTimeout(slot.idleTimer);
			slot.idleTimer = null;
		}
		slot.owner = null;
		if (slot.closed || this.destroyed || dirty) {
			void this.evict(slot);
			return;
		}
		let idleCount = 0;
		for (const candidate of this.slots) {
			if (!candidate.closed && candidate.owner === null) idleCount++;
		}
		if (idleCount > MAX_WARM_IDLE_SLOTS) {
			void this.evict(slot);
			return;
		}
		slot.idleTimer = setTimeout(() => {
			void this.evict(slot);
		}, this.idleTimeoutMs);
		slot.idleTimer.unref();
	}

	async close(): Promise<void> {
		this.destroyed = true;
		const closing: Promise<void>[] = [];
		for (const slot of [...this.slots]) {
			closing.push(this.evict(slot));
		}
		await Promise.all(closing);
	}

	destroy(): void {
		void this.close();
	}

	private handleSlotUnexpectedClose(slot: PoolSlot): void {
		if (slot.idleTimer) {
			clearTimeout(slot.idleTimer);
			slot.idleTimer = null;
		}
		slot.closed = true;
		this.slots.delete(slot);
		const owner = slot.owner;
		slot.owner = null;
		owner?.handleSlotLost(slot);
	}

	private async evict(slot: PoolSlot): Promise<void> {
		if (slot.idleTimer) {
			clearTimeout(slot.idleTimer);
			slot.idleTimer = null;
		}
		if (slot.closed) {
			this.slots.delete(slot);
			return;
		}
		slot.closed = true;
		slot.owner = null;
		this.slots.delete(slot);
		try {
			await slot.stream.close();
		} catch (error) {
			loggers.stt.debug(
				'Error closing pooled STT stream: %s',
				error instanceof Error ? error.message : String(error),
			);
		}
	}
}

class PooledSttStream implements ISttStream {
	private slot: PoolSlot | null = null;
	private acquiring: Promise<void> | null = null;
	private pendingFrames: Buffer[] = [];
	private pendingBytes = 0;
	private pendingFinalMs: number | null = null;
	private hasUncommittedAudio = false;
	private awaitingFinal = false;
	private finalTimer: NodeJS.Timeout | null = null;
	private closed = false;
	private finalWaiters = new Set<() => void>();
	private unexpectedCloseListener: (() => void) | null = null;
	private readonly maxBufferBytes: number;

	constructor(
		private pool: RoomSttPool,
		private metadata: SttStreamMetadata,
		private onTranscript: (event: SttTranscriptEvent) => void,
	) {
		this.maxBufferBytes =
			(metadata.sampleRate * 2 * MAX_STT_UTTERANCE_MS) / 1000;
	}

	isClosed(): boolean {
		return this.closed;
	}

	sendAudio(frame: Buffer): boolean {
		if (this.closed) return false;
		if (this.slot && !this.slot.closed && !this.awaitingFinal) {
			this.hasUncommittedAudio = true;
			return this.slot.stream.sendAudio(frame);
		}
		if (!this.slot && !this.acquiring) {
			const warm = this.pool.takeIdle(this);
			if (warm) {
				this.slot = warm;
				this.hasUncommittedAudio = true;
				return warm.stream.sendAudio(frame);
			}
			this.startAcquire();
		}
		if (this.pendingBytes + frame.length > this.maxBufferBytes) return false;
		this.pendingFrames.push(Buffer.from(frame));
		this.pendingBytes += frame.length;
		return true;
	}

	markFinal(durationMs: number): void {
		if (this.closed) return;
		if (
			this.slot &&
			!this.slot.closed &&
			!this.awaitingFinal &&
			this.hasUncommittedAudio
		) {
			this.hasUncommittedAudio = false;
			this.awaitingFinal = true;
			this.armFinalTimeout(this.slot);
			this.slot.stream.markFinal(durationMs);
			return;
		}
		if (this.pendingFrames.length > 0) {
			this.pendingFinalMs = durationMs;
		}
	}

	onUnexpectedClose(listener: () => void): void {
		this.unexpectedCloseListener = listener;
	}

	handleTranscript(slot: PoolSlot, event: SttTranscriptEvent): void {
		if (this.slot !== slot) return;
		this.onTranscript(event);
		if (!event.isFinal) return;
		this.clearFinalTimeout();
		this.awaitingFinal = false;
		this.resolveFinalWaiters();
		if (!this.closed && this.pendingFrames.length > 0) {
			this.flushPendingToSlot(slot);
			return;
		}
		this.slot = null;
		this.pool.release(slot, this.hasUncommittedAudio);
	}

	handleSlotLost(slot: PoolSlot): void {
		if (this.slot !== slot) return;
		this.clearFinalTimeout();
		this.slot = null;
		this.hasUncommittedAudio = false;
		this.awaitingFinal = false;
		this.pendingFrames = [];
		this.pendingBytes = 0;
		this.pendingFinalMs = null;
		this.resolveFinalWaiters();
		if (!this.closed) this.unexpectedCloseListener?.();
	}

	async close(): Promise<void> {
		this.closed = true;
		this.pendingFrames = [];
		this.pendingBytes = 0;
		this.pendingFinalMs = null;
		if (this.acquiring) await this.acquiring;
		if (this.slot && this.awaitingFinal) {
			await this.waitForFinal();
		}
		this.clearFinalTimeout();
		if (this.slot) {
			const slot = this.slot;
			this.slot = null;
			this.pool.release(slot, this.hasUncommittedAudio || this.awaitingFinal);
		}
	}

	private startAcquire(): void {
		this.acquiring = this.pool
			.openSlot(this, this.metadata)
			.then((slot) => {
				if (this.closed) {
					this.pool.release(slot, false);
					return;
				}
				this.slot = slot;
				if (this.pendingFrames.length > 0) {
					this.flushPendingToSlot(slot);
				} else {
					this.slot = null;
					this.pool.release(slot, false);
				}
			})
			.catch((error) => {
				this.pendingFrames = [];
				this.pendingBytes = 0;
				this.pendingFinalMs = null;
				if (!this.closed) {
					loggers.stt.warn(
						'Failed to acquire pooled STT stream for %s: %s',
						this.metadata.sessionId,
						error instanceof Error ? error.message : String(error),
					);
					this.unexpectedCloseListener?.();
				}
			})
			.finally(() => {
				this.acquiring = null;
			});
	}

	private flushPendingToSlot(slot: PoolSlot): void {
		const frames = this.pendingFrames;
		const finalMs = this.pendingFinalMs;
		this.pendingFrames = [];
		this.pendingBytes = 0;
		this.pendingFinalMs = null;
		if (frames.length > 0) {
			const combined = frames.length === 1 ? frames[0] : Buffer.concat(frames);
			if (!slot.stream.sendAudio(combined)) {
				this.hasUncommittedAudio = false;
				this.slot = null;
				this.pool.release(slot, true);
				return;
			}
			this.hasUncommittedAudio = true;
		}
		if (finalMs !== null && this.hasUncommittedAudio) {
			this.hasUncommittedAudio = false;
			this.awaitingFinal = true;
			this.armFinalTimeout(slot);
			slot.stream.markFinal(finalMs);
		}
	}

	private armFinalTimeout(slot: PoolSlot): void {
		this.clearFinalTimeout();
		this.finalTimer = setTimeout(() => {
			this.finalTimer = null;
			if (this.slot !== slot || !this.awaitingFinal) return;
			this.awaitingFinal = false;
			this.slot = null;
			this.resolveFinalWaiters();
			this.pool.release(slot, true);
			if (this.closed || this.pendingFrames.length === 0) return;
			const warm = this.pool.takeIdle(this);
			if (warm) {
				this.slot = warm;
				this.flushPendingToSlot(warm);
			} else if (!this.acquiring) {
				this.startAcquire();
			}
		}, FINAL_RESPONSE_TIMEOUT_MS);
		this.finalTimer.unref();
	}

	private clearFinalTimeout(): void {
		if (!this.finalTimer) return;
		clearTimeout(this.finalTimer);
		this.finalTimer = null;
	}

	private waitForFinal(): Promise<void> {
		if (!this.awaitingFinal) return Promise.resolve();
		return new Promise((resolve) => {
			const done = () => {
				clearTimeout(timer);
				this.finalWaiters.delete(done);
				resolve();
			};
			const timer = setTimeout(done, FINAL_WAIT_TIMEOUT_MS);
			timer.unref();
			this.finalWaiters.add(done);
		});
	}

	private resolveFinalWaiters(): void {
		for (const resolve of [...this.finalWaiters]) resolve();
	}
}
