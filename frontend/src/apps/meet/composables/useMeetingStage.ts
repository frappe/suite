import { inject, provide, type InjectionKey, type Ref } from "vue";
import type { User } from "./useCurrentUser";
import type { GridLayout } from "./useGridLayout";
import type { Participant } from "../utils/media/ParticipantManager";

export interface MeetingStage {
	local: Ref<User>;
	cameraOn: Ref<boolean>;
	micOn: Ref<boolean>;
	participants: Ref<Record<string, Participant>>;
	activeSpeakerIds: Ref<string[]>;
	grid: GridLayout;
	video: {
		local: (element: unknown) => void;
		remote: (id: string, element: HTMLVideoElement | null) => void;
		screen: (id: string, element: HTMLVideoElement | null) => void;
	};
	audioStream: (participantId: string) => MediaStream | null;
	setVisibleParticipants: (participantIds: string[]) => void;
}

const stageKey: InjectionKey<MeetingStage> = Symbol("meet-stage");

export function provideMeetingStage(stage: MeetingStage) {
	provide(stageKey, stage);
}

export function useMeetingStage() {
	return inject(stageKey, null);
}
