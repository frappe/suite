import { inject, provide, type InjectionKey, type Ref } from 'vue'

import type { Participant } from '../utils/media/ParticipantManager'
import type { SharedStageState } from '../utils/sharedStage'
import type { User } from './useCurrentUser'
import type { GridLayout } from './useGridLayout'
import type { RaiseHandStore } from './useRaiseHandStore'
import type { ReactionStore } from './useReactionStore'

export interface StageActivity {
  hands: RaiseHandStore
  reactions: ReactionStore
}

export interface StageTracks {
  localVideo: () => MediaStreamTrack | null
  localAudio: () => MediaStreamTrack | null
  remoteVideo: (participantId: string) => MediaStreamTrack | null
  remoteAudio: (participantId: string) => MediaStreamTrack | null
  screenVideo: (share: {
    source: 'local' | 'remote'
    participantId: string
    consumerId?: string
  }) => MediaStreamTrack | null
}

export interface MeetingStage {
  local: Ref<User>
  cameraOn: Ref<boolean>
  micOn: Ref<boolean>
  participants: Ref<Record<string, Participant>>
  activeSpeakerIds: Ref<string[]>
  sharedStage?: Ref<SharedStageState | null>
  grid: GridLayout
  activity?: {
    raisedHands: Ref<RaiseHandStore['raisedHands']>
    reactions: Ref<ReactionStore['reactions']>
  }
  video: {
    local: (element: unknown) => void
    remote: (id: string, element: HTMLVideoElement | null) => void
    screen: (id: string, element: HTMLVideoElement | null) => void
  }
  audioStream: (participantId: string) => MediaStream | null
  setVisibleParticipants: (participantIds: string[]) => void
  tracks?: StageTracks
  setPictureInPictureParticipant?: (participantId: string | null) => void
  localNetworkQuality?: Ref<string>
}

const stageKey: InjectionKey<MeetingStage> = Symbol('meet-stage')

export function provideMeetingStage(stage: MeetingStage) {
  provide(stageKey, stage)
}

export function useMeetingStage() {
  return inject(stageKey, null)
}
