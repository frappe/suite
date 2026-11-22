import type { Server } from 'socket.io';
import type { SFUConfig } from '../../config';
import type { MediasoupManager } from '../../mediasoup/MediasoupManager';
import type { SttManager } from '../../stt/SttManager';
import type { Telemetry } from '../../telemetry/Telemetry';
import type { ClientToServerEvents, ServerToClientEvents } from '../../types';
import type { RateLimiter } from '../../utils/rateLimiter';
import type { AuthManager } from '../AuthManager';
import type { E2EEEpochRelay } from '../E2EEEpochRelay';
import type { E2eeRosterStore } from '../E2eeRosterStore';
import type { ParticipantConnectionLifecycle } from '../ParticipantConnectionLifecycle';
import type { RoomLifecycleCoordinator } from '../RoomLifecycleCoordinator';
import type { RoomMediaExclusion } from '../RoomMediaExclusion';
import type { RoomRegistry } from '../RoomRegistry';

export interface HandlerDeps {
	io: Server<ClientToServerEvents, ServerToClientEvents>;
	registry: RoomRegistry;
	roomLifecycle: RoomLifecycleCoordinator;
	mediaExclusion?: RoomMediaExclusion;
	mediasoup: MediasoupManager;
	authManager: AuthManager;
	rateLimiter: RateLimiter;
	sttManager?: SttManager;
	e2eeEpochRelay: E2EEEpochRelay;
	e2eeRoster: E2eeRosterStore;
	participantConnections: ParticipantConnectionLifecycle;
	telemetry: Telemetry;
	runtime: SFUConfig['runtime'];
}
