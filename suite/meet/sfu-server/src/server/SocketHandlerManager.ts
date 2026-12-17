import type { Server } from 'socket.io';
import type { SFUConfig } from '../config';
import type { MediasoupManager } from '../mediasoup/MediasoupManager';
import type { SttManager } from '../stt/SttManager';
import type { Telemetry } from '../telemetry/Telemetry';
import type {
	ClientToServerEvents,
	RecordedContentShare,
	RecordingProofRequest,
	ServerToClientEvents,
} from '../types';
import { loggers } from '../utils/logger';
import { RateLimiter } from '../utils/rateLimiter';
import type { AuthManager } from './AuthManager';
import { E2EEEpochRelay } from './E2EEEpochRelay';
import type { E2eeCoordinatorPersistence } from './E2eeCoordinatorPersistence';
import type { E2eeRosterStore } from './E2eeRosterStore';
import { registerAuthHandlers } from './handlers/AuthHandlers';
import { registerChatHandlers } from './handlers/ChatHandlers';
import { registerClientTelemetryHandlers } from './handlers/ClientTelemetryHandlers';
import { registerConsumerHandlers } from './handlers/ConsumerHandlers';
import { registerDisconnectHandlers } from './handlers/DisconnectHandlers';
import { registerErrorHandlers } from './handlers/ErrorHandlers';
import type { HandlerDeps } from './handlers/Handler';
import { registerHostControlHandlers } from './handlers/HostControlHandlers';
import { registerMediaControlHandlers } from './handlers/MediaControlHandlers';
import { registerPollHandlers } from './handlers/PollHandlers';
import { registerProducerHandlers } from './handlers/ProducerHandlers';
import { registerRaiseHandHandlers } from './handlers/RaiseHandHandlers';
import { registerReactionHandlers } from './handlers/ReactionHandlers';
import { registerRoomJoinHandlers } from './handlers/RoomJoinHandlers';
import { registerRoomQueryHandlers } from './handlers/RoomQueryHandlers';
import { registerScreenShareHandlers } from './handlers/ScreenShareHandlers';
import { registerSttHandlers } from './handlers/SttHandlers';
import { registerWebRtcTransportHandlers } from './handlers/WebRtcTransportHandlers';
import { ParticipantConnectionLifecycle } from './ParticipantConnectionLifecycle';
import type { RecordingGrantManager } from './RecordingGrantManager';
import { RoomLifecycleCoordinator } from './RoomLifecycleCoordinator';
import type { RoomMediaExclusion } from './RoomMediaExclusion';
import { RoomRegistry } from './RoomRegistry';

const RECORDING_PROOF_TIMEOUT_MS = 10_000;
const RECORDING_PROOF_KEYS = ['protocol_version', 'signature'] as const;

export class SocketHandlerManager {
	private io: Server<ClientToServerEvents, ServerToClientEvents>;
	private mediasoup: MediasoupManager;
	private authManager: AuthManager;
	private registry: RoomRegistry;
	private rateLimiter: RateLimiter;
	private e2eeEpochRelay: E2EEEpochRelay;
	private roomLifecycle: RoomLifecycleCoordinator;
	private participantConnections: ParticipantConnectionLifecycle;
	private telemetry: Telemetry;
	private registerHandlers: ((socket: import('socket.io').Socket) => void)[];
	private idleExpirySweep: NodeJS.Timeout | null = null;

	constructor(
		io: Server<ClientToServerEvents, ServerToClientEvents>,
		mediasoup: MediasoupManager,
		authManager: AuthManager,
		telemetry: Telemetry,
		roster: E2eeRosterStore,
		private readonly runtime: SFUConfig['runtime'],
		coordinatorPersistence?: E2eeCoordinatorPersistence,
		private readonly recordingGrantManager?: RecordingGrantManager,
		sttManager?: SttManager,
		mediaExclusion?: RoomMediaExclusion,
	) {
		this.io = io;
		this.mediasoup = mediasoup;
		this.authManager = authManager;
		this.telemetry = telemetry;
		this.rateLimiter = new RateLimiter();
		this.registry = new RoomRegistry(io);
		this.e2eeEpochRelay = new E2EEEpochRelay(
			io,
			this.registry.getFullAccessSockets(),
			this.registry.getParticipantToSender(),
			coordinatorPersistence,
			this.rateLimiter,
			telemetry,
			this.runtime.bypassRateLimits,
		);
		this.e2eeEpochRelay.setRoster(roster);
		sttManager?.setEmitToSockets((roomId, socketIds, event, ...args) => {
			this.registry.emitToFullAccessSockets(roomId, socketIds, event, ...args);
		});
		this.roomLifecycle = new RoomLifecycleCoordinator(
			this.registry,
			this.e2eeEpochRelay,
			roster,
			this.mediasoup,
		);
		this.participantConnections = new ParticipantConnectionLifecycle(
			this.registry,
			this.roomLifecycle,
			this.mediasoup,
			this.e2eeEpochRelay,
			roster,
		);

		const deps: HandlerDeps = {
			io,
			registry: this.registry,
			roomLifecycle: this.roomLifecycle,
			mediaExclusion,
			mediasoup,
			authManager,
			rateLimiter: this.rateLimiter,
			sttManager,
			e2eeEpochRelay: this.e2eeEpochRelay,
			e2eeRoster: roster,
			participantConnections: this.participantConnections,
			telemetry,
			runtime: this.runtime,
		};

		this.registerHandlers = [
			registerAuthHandlers(deps),
			registerClientTelemetryHandlers(deps),
			registerRoomJoinHandlers(deps),
			registerRoomQueryHandlers(deps),
			registerWebRtcTransportHandlers(deps),
			registerProducerHandlers(deps),
			registerConsumerHandlers(deps),
			registerMediaControlHandlers(deps),
			registerHostControlHandlers(deps),
			registerScreenShareHandlers(deps),
			registerPollHandlers(deps),
			registerSttHandlers(deps),
			registerChatHandlers(deps),
			registerReactionHandlers(deps),
			registerRaiseHandHandlers(deps),
			registerDisconnectHandlers(deps),
			registerErrorHandlers(deps),
		];

		this.mediasoup.onCameraLayerDemand((roomId, peerId, demand) => {
			const socket = Array.from(this.io.sockets.sockets.values()).find(
				(candidate) =>
					candidate.scope === 'full' &&
					candidate.peerId === peerId &&
					candidate.roomId === roomId,
			);
			if (
				socket?.participantId &&
				this.registry.isParticipantOwner(socket, roomId, socket.participantId)
			)
				socket.emit('producer:camera_layers', demand);
		});

		this.mediasoup.onProducerClosed((event) => {
			this.registry.emitProducerClosed(event.roomId, {
				participantId: event.participantId,
				producerId: event.producerId,
				kind: event.kind,
				isScreen: event.isScreen,
				reason: event.reason,
				source: event.source,
				details: event.details,
			});
			for (const removed of event.removedConsumers) {
				const targetSocket = Array.from(this.io.sockets.sockets.values()).find(
					(socket) =>
						socket.peerId === removed.peerId &&
						socket.roomId === removed.roomId,
				);
				if (targetSocket) {
					targetSocket.emit('consumer_closed', {
						consumerId: removed.consumerId,
					});
				} else {
					this.registry.emitToFullAccessParticipants(
						event.roomId,
						'consumer_closed',
						{
							consumerId: removed.consumerId,
							peerId: removed.peerId,
						},
					);
				}
			}
		});

		this.mediasoup.onNetworkQualityUpdate((roomId, peerId, quality) => {
			const socket = Array.from(this.io.sockets.sockets.values()).find(
				(candidate) =>
					candidate.scope === 'full' &&
					candidate.peerId === peerId &&
					candidate.roomId === roomId,
			);
			const participantId = socket?.participantId;
			if (
				!socket ||
				!participantId ||
				!this.registry.isParticipantOwner(socket, roomId, participantId)
			)
				return;
			this.registry.emitToFullAccessParticipants(
				roomId,
				'network_quality_update',
				{
					participantId,
					quality,
				},
			);
		});
	}

	setContentShare(
		room: string,
		share: RecordedContentShare | null,
		sequence: number,
	): boolean {
		return this.registry.setContentShare(room, share, sequence);
	}

	isMediaRoomOccupied(room: string): boolean {
		return (
			this.registry.hasHumanParticipants(room) ||
			this.registry.getRecorderSockets(room).length > 0 ||
			this.roomLifecycle.hasReconnectGrace(room)
		);
	}

	setupSocketHandlers(): void {
		this.io.use((socket, next) => {
			if (!this.authManager.authenticateSocket(socket)) {
				this.telemetry.socketConnections.inc({ outcome: 'failure' });
				loggers.telemetry.event('socket_connection', { outcome: 'failure' });
				this.telemetry.authEvents.inc({
					stage: 'connection',
					reason: 'invalid_token',
					outcome: 'failure',
				});
				return next(new Error('Authentication failed'));
			}
			this.telemetry.socketConnections.inc({ outcome: 'success' });
			loggers.telemetry.event('socket_connection', { outcome: 'success' });
			this.telemetry.authEvents.inc({
				stage: 'connection',
				reason: 'valid',
				outcome: 'success',
			});
			next();
		});

		this.io.on('connection', (socket) => {
			let challenge =
				socket.scope === 'recording' &&
				socket.recordingClaims &&
				this.recordingGrantManager
					? this.recordingGrantManager.createChallenge(
							socket.recordingClaims,
							socket.id,
						)
					: undefined;
			let proofTimeout: NodeJS.Timeout | undefined;
			const clearProofTimeout = () => {
				if (proofTimeout) clearTimeout(proofTimeout);
				proofTimeout = undefined;
			};
			if (challenge) {
				proofTimeout = setTimeout(() => {
					proofTimeout = undefined;
					if (!socket.recordingProofComplete) socket.disconnect(true);
				}, RECORDING_PROOF_TIMEOUT_MS);
				proofTimeout.unref();
				socket.once('disconnect', clearProofTimeout);
			}
			socket.use((packet, next) => {
				if (socket.scope === 'recording' && !socket.recordingProofComplete) {
					if (packet[0] !== 'recording:proof') {
						socket.disconnect(true);
						return;
					}
				}
				if (this.authManager.isTokenExpired(socket)) {
					this.telemetry.authEvents.inc({
						stage: 'expiry',
						reason: 'middleware_guard',
						outcome: 'failure',
					});
					this.authManager.triggerTokenExpiry(socket, 'middleware_guard');
					if (packet[0] !== 'auth:update_token') return;
				}
				next();
			});

			if (challenge && this.recordingGrantManager) {
				const manager = this.recordingGrantManager;
				socket.once('recording:proof', async (data, callback) => {
					try {
						const claims = socket.recordingClaims;
						if (!claims || !challenge || !isRecordingProofRequest(data))
							throw new Error('Invalid recording proof');
						const expiresAt = await manager.verifyProofAndConsume(
							claims,
							challenge,
							data.signature,
							socket.id,
						);
						this.registry.activateRecorder(
							socket,
							claims.recording_id,
							claims.recorder_job_id,
						);
						socket.recordingProofComplete = true;
						clearProofTimeout();
						socket.tokenExpiresAt = expiresAt * 1000;
						challenge = undefined;
						callback({ protocol_version: 1, success: true });
					} catch (error) {
						clearProofTimeout();
						callback({
							protocol_version: 1,
							success: false,
							reason_code: 'invalid_proof',
							diagnostic: (error instanceof Error
								? error.message
								: String(error)
							).slice(0, 256),
						});
						socket.disconnect(true);
					}
				});
				socket.emit('recording:challenge', challenge);
			}

			for (const register of this.registerHandlers) {
				register(socket);
			}
			if (socket.scope !== 'recording') this.e2eeEpochRelay.setup(socket);
		});

		this.idleExpirySweep = setInterval(
			() => this.sweepExpiredSockets(),
			30_000,
		);
	}

	private sweepExpiredSockets(): void {
		for (const [, socket] of this.io.sockets.sockets) {
			if (this.authManager.isTokenExpired(socket)) {
				this.telemetry.authEvents.inc({
					stage: 'expiry',
					reason: 'idle_sweep',
					outcome: 'failure',
				});
				loggers.authManager.debug(
					'Idle sweep: disconnecting expired socket %s (user %s)',
					socket.id,
					socket.userId,
				);
				this.authManager.triggerTokenExpiry(socket, 'idle_sweep');
			}
		}
	}

	stop(): void {
		this.roomLifecycle.stop();
		if (this.idleExpirySweep) {
			clearInterval(this.idleExpirySweep);
			this.idleExpirySweep = null;
		}
	}
}

export function isRecordingProofRequest(
	value: unknown,
): value is RecordingProofRequest {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
	const keys = Object.keys(value);
	return (
		keys.length === RECORDING_PROOF_KEYS.length &&
		RECORDING_PROOF_KEYS.every((key) => keys.includes(key)) &&
		'protocol_version' in value &&
		value.protocol_version === 1 &&
		'signature' in value &&
		typeof value.signature === 'string' &&
		value.signature.length > 0
	);
}
