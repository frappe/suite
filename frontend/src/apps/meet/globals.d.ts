export {}

declare global {
  interface Window {
    __meetDiagnosticsConsoleBuffer: import('./utils/diagnostics/consoleBuffer').DiagnosticsStore
  }

  interface AudioContext {
    setSinkId?: (deviceId: string) => Promise<void>
  }

  interface MediaStreamTrackProcessorInit {
    track?: MediaStreamTrack
  }

  var FaceDetection: typeof import('@mediapipe/face_detection').FaceDetection | undefined

  var SelfieSegmentation:
    | typeof import('@mediapipe/selfie_segmentation').SelfieSegmentation
    | undefined
}
