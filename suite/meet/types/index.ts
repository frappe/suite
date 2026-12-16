export interface SharedStageState {
	epoch: string;
	protocolVersion: 1;
	version: number;
	participantIds: string[];
	activeSpeakerIds: string[];
	presentationOrders?: Record<string, string[]>;
	excludedParticipantId?: string;
}

export type SFUScope = 'presence-preview' | 'full' | 'recording';

export interface RecordingJoinRequest {
	roomId: string;
}

export interface RecordingProofChallenge {
	protocol_version: 1;
	jti: string;
	socket_id: string;
	nonce: string;
	issued_at: number;
	expires_at: number;
}

export interface RecordingProofRequest {
	protocol_version: 1;
	signature: string;
}

export interface RecorderStageParticipant {
	participant_id: string;
	name: string;
	avatar?: string;
	audio_enabled: boolean;
	video_enabled: boolean;
}

export interface RecorderStageProducer {
	producer_id: string;
	participant_id: string;
	kind: 'audio' | 'video';
	paused: boolean;
	is_screen: boolean;
	observed_at: string;
}

export type RecorderProjectionVersion = 1 | 2;

export type ContentShareKind =
	| 'document'
	| 'spreadsheet'
	| 'presentation'
	| 'whiteboard';

export interface RecordedContentShare {
	title: string;
	sharer_name: string;
	kind: ContentShareKind;
}

const CONTENT_SHARE_KINDS: ReadonlySet<string> = new Set<ContentShareKind>([
	'document',
	'spreadsheet',
	'presentation',
	'whiteboard',
]);
const MAX_SHARE_TITLE = 200;
const MAX_SHARER_NAME = 140;

function boundedText(value: unknown, max: number): value is string {
	return (
		typeof value === 'string' &&
		value.trim().length > 0 &&
		[...value].length <= max
	);
}

function isContentShareKind(value: unknown): value is ContentShareKind {
	return typeof value === 'string' && CONTENT_SHARE_KINDS.has(value);
}

export function parseRecordedContentShare(
	value: unknown,
): RecordedContentShare | null {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	if (Object.keys(value).sort().join(',') !== 'kind,sharer_name,title')
		return null;
	const title = 'title' in value ? value.title : undefined;
	const sharerName = 'sharer_name' in value ? value.sharer_name : undefined;
	const kind = 'kind' in value ? value.kind : undefined;
	if (
		!boundedText(title, MAX_SHARE_TITLE) ||
		!boundedText(sharerName, MAX_SHARER_NAME) ||
		!isContentShareKind(kind)
	)
		return null;
	return { title, sharer_name: sharerName, kind };
}

export interface RecorderStageSnapshot {
	protocol_version: RecorderProjectionVersion;
	room_id: string;
	cursor: number;
	observed_at: string;
	participants: RecorderStageParticipant[];
	producers: RecorderStageProducer[];
	raised_hands: Record<string, string>;
	active_speaker_ids: string[];
	shared_stage?: SharedStageState;
	content_share?: RecordedContentShare;
}

export type RecorderStageProjectionPayload =
	| { type: 'shared_stage'; state: SharedStageState }
	| { type: 'participant_joined'; participant: RecorderStageParticipant }
	| { type: 'participant_updated'; participant: RecorderStageParticipant }
	| { type: 'participant_left'; participant_id: string }
	| { type: 'producer_created'; producer: RecorderStageProducer }
	| { type: 'producer_updated'; producer_id: string; paused: boolean }
	| {
			type: 'producer_closed';
			producer_id: string;
			participant_id: string;
			is_screen: boolean;
	  }
	| {
			type: 'media_control';
			participant_id: string;
			action: MediaControlAction;
	  }
	| { type: 'active_speaker'; participant_ids: string[] }
	| { type: 'content_share'; share: RecordedContentShare | null }
	| { type: 'hand_raised'; participant_id: string; raised: boolean }
	| { type: 'reaction'; from_user: string; reaction: string }
	| {
			type: 'chat_message';
			message_id: string;
			message: string;
			from_user: string;
			from_name: string;
	  };

export interface RecorderStageProjectionEvent {
	protocol_version: RecorderProjectionVersion;
	room_id: string;
	cursor: number;
	observed_at: string;
	payload: RecorderStageProjectionPayload;
}

export type RecordingProjectionSnapshotResponse =
	| { success: true; snapshot: RecorderStageSnapshot }
	| { success: false; error: string };

export type RecordingProofResponse =
	| { protocol_version: 1; success: true }
	| {
			protocol_version: 1;
			success: false;
			reason_code: 'invalid_proof';
			diagnostic?: string;
	  };

export interface UserData {
	name: string;
	userId: string;
	avatar?: string;
	audio_enabled: boolean;
	video_enabled: boolean;
	is_guest?: boolean;
}

export interface ParticipantInfo {
	id: string;
	user_id: string;
	senderId?: number;
	sender_id?: number;
	is_host?: boolean;
	info: {
		name?: string;
		userId: string;
		avatar?: string;
		audio_enabled: boolean;
		video_enabled: boolean;
		is_guest?: boolean;
	};
}

export interface PreviewParticipantInfo {
	id: string;
	info: {
		name?: string;
		avatar?: string;
	};
}

export type MediaControlAction = 'mute' | 'unmute' | 'video_off' | 'video_on';

export type HostControlAction =
	| 'mute_participant'
	| 'kick_participant'
	| 'ban_participant'
	| 'lower_hand';

export type ProducerCloseReason =
	| 'user-click'
	| 'track-ended'
	| 'publish-failed'
	| 'cleanup';

export type ProducerCloseSource = 'screen-share';

export interface ProducerCloseTrackSettings {
	aspectRatio?: number;
	autoGainControl?: boolean;
	channelCount?: number;
	deviceId?: string;
	displaySurface?: string;
	echoCancellation?: boolean;
	facingMode?: string;
	frameRate?: number;
	groupId?: string;
	height?: number;
	latency?: number;
	logicalSurface?: boolean;
	noiseSuppression?: boolean;
	restrictOwnAudio?: boolean;
	sampleRate?: number;
	sampleSize?: number;
	screenPixelRatio?: number;
	suppressLocalAudioPlayback?: boolean;
	width?: number;
}

export interface ProducerCloseDetails {
	trackId?: string;
	trackReadyState?: 'live' | 'ended';
	trackSettings?: ProducerCloseTrackSettings;
	message?: string;
}

export interface ScreenShareData {
	streamId?: string;
	kind?: 'video';
	isScreen?: boolean;
	reason?: ProducerCloseReason;
	source?: ProducerCloseSource;
	producerId?: string;
	details?: ProducerCloseDetails;
	startedAt?: number;
	stoppedAt?: number;
}

export type ChatQuote = Pick<ChatMessage, 'messageId' | 'message' | 'fromName'>;

export interface ChatMessage {
	edited?: boolean;
	roomId: string;
	messageId: string;
	message: string;
	fromUser: string;
	fromName: string;
	timestamp: string;
	clientId?: string;
	replyTo?: ChatQuote;
}

export interface PinnedChatMessage {
	edited?: boolean;
	replyTo?: ChatQuote;
	messageId: string;
	message: string;
	fromUser: string;
	fromName: string;
	timestamp: string;
}

export interface ReactionMessage {
	roomId: string;
	reaction: string;
	fromUser: string;
	fromName: string;
	timestamp: string;
}

export interface ParticipantJoinedEvent {
	roomId: string;
	participantId: string;
	userData: UserData | Pick<UserData, 'name' | 'avatar'>;
}

export interface ParticipantUpdatedEvent {
	roomId: string;
	participantId: string;
	userData: UserData;
}

export interface ParticipantLeftEvent {
	roomId: string;
	participantId: string;
}

export type ProducerKind = 'audio' | 'video';

export interface ProducerCreatedEvent {
	roomId: string;
	producerId: string;
	participantId: string;
	kind: ProducerKind;
	paused: boolean;
	isScreen: boolean;
}

export interface ProducerClosedEvent {
	roomId: string;
	producerId: string;
	participantId: string;
	kind: ProducerKind;
	isScreen: boolean;
	reason?: ProducerCloseReason;
	source?: ProducerCloseSource;
	details?: ProducerCloseDetails;
}

export interface ConsumerClosedEvent {
	consumerId: string;
	peerId?: string;
}

export interface MediaControlUpdateEvent {
	participantId: string;
	action: MediaControlAction;
	timestamp: string;
}

export interface HostControlUpdateEvent {
	action: HostControlAction;
	targetParticipantId: string;
	hostId: string;
	timestamp: string;
}

export interface ScreenShareStartedEvent {
	participantId: string;
	shareData: ScreenShareData;
	timestamp: string;
}

export interface ScreenShareStoppedEvent {
	participantId: string;
	producerId: string;
	timestamp: string;
	reason?: string;
}

export interface ActiveSpeakerEvent {
	participantIds: string[];
}

export interface SFUErrorEvent {
	error: string;
	timestamp: string;
}

export interface AuthExpiredEvent {
	timestamp: string;
	reason: string;
}

export interface NetworkQualityUpdateEvent {
	participantId: string;
	quality: 'good' | 'poor' | 'critical';
}

export interface HandRaisedEvent {
	participantId: string;
	raised: boolean;
	timestamp: string;
}

export interface ExistingRaisedHandsEvent {
	hands: Record<string, string>;
}

export interface UpdateTokenRequest {
	token: string;
}

export interface MediaState {
	audio_enabled: boolean;
	video_enabled: boolean;
}

export type E2EEMode = 'insertable-streams' | 'none';

export interface E2EECapability {
	supported: boolean;
	mode: E2EEMode;
}

export interface E2EESessionMetadata {
	enabled: boolean;
	capability: E2EECapability;
	ecdhPublicKey?: string;
}

export type E2eeEpochEnvelope =
	| E2eeEpochKeyPackageRequest
	| E2eeEpochGenesisRequest
	| E2eeEpochKeyPackage
	| E2eeEpochCommitRequest
	| E2eeEpochCommit
	| E2eeEpochWelcome
	| E2eeEpochAck
	| E2eeEpochResyncRequest
	| E2eeEpochJoinStatus;

export type E2eeEpochKeyPackageRequest = {
	type: 'key-package-request';
	epochNumber: number;
	reason: 'enable' | 'join' | 'reconnect';
};

export type E2eeEpochGenesisRequest = {
	type: 'genesis-request';
	epochNumber: 1;
	message: string;
};

export type E2eeEpochKeyPackage = {
	type: 'key-package';
	fromParticipantId: string;
	fromSenderId: number;
	epochNumber: number;
	reason?: 'enable' | 'join' | 'reconnect';
	keyPackage: string;
};

export type E2eeEpochCommitRequest = {
	type: 'commit-request';
	epochNumber: number;
	nextEpochNumber: number;
	membershipDeltaId: string;
	membershipDeltaHash: string;
	rosterHash: string;
	committerSenderId: number;
	joiningSenderIds: number[];
	removedSenderIds?: number[];
};

export type E2eeEpochCommit = {
	type: 'commit';
	fromParticipantId: string;
	fromSenderId: number;
	previousEpochNumber: number;
	epochNumber: number;
	membershipDeltaId: string;
	membershipDeltaHash: string;
	rosterHash: string;
	mlsCommit: string;
};

export type E2eeEpochWelcome = {
	type: 'welcome';
	fromParticipantId: string;
	fromSenderId: number;
	toParticipantId: string;
	toSenderId: number;
	epochNumber: number;
	mlsWelcome: string;
};

export type E2eeEpochAck = {
	type: 'ack';
	fromParticipantId: string;
	fromSenderId: number;
	epochNumber: number;
};

export type E2eeEpochResyncRequest = {
	type: 'resync-request';
	fromParticipantId: string;
	fromSenderId: number;
	knownEpochNumber?: number;
};

export type E2eeEpochJoinStatus = {
	type: 'join-status';
	status: 'pending' | 'failed';
	reason?: 'waiting-for-admitter' | 'waiting-for-host';
	epochNumber: number;
	message: string;
};

export interface JoinRoomRequest {
	roomId: string;
	connectionId?: string;
	conflictId?: string;
	userData: UserData;
	mediaState: MediaState;
	e2ee?: E2EESessionMetadata;
}

export interface CreateWebRtcTransportRequest {
	direction: 'send' | 'recv';
	encryptionEnabled?: boolean;
}

export interface MediaControlRequest {
	action: MediaControlAction;
}

export interface HostControlRequest {
	action: HostControlAction;
	targetParticipantId: string;
}

export interface ScreenShareRequest {
	action: 'start_share' | 'stop_share';
	shareData?: ScreenShareData;
}

export interface ChatSendRequest {
	message: string;
	replyToId?: string;
	clientId?: string;
}

export interface ReactionSendRequest {
	reaction: string;
	clientId?: string;
}

export interface ConsumerUpdatePreferencesRequest {
	consumerId: string;
	visible: boolean;
	width?: number;
	height?: number;
}

export interface RaiseHandRequest {
	raised: boolean;
}

export interface LeaveRoomRequest {
	roomId?: string;
}

export interface TranscriptSegment {
	participantId: string;
	participantName?: string;
	text: string;
	isFinal: boolean;
	timestamp: string;
	segmentStart: number;
	segmentEnd: number;
}

export interface SttSegmentEvent {
	roomId: string;
	segment: TranscriptSegment;
}

export interface SttToggleRequest {
	enabled: boolean;
}
