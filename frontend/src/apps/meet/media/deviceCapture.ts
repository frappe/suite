import { translate as __ } from '@/platform/translation'

import { errorCodeOf, type LocalInput } from './sdk'

function errorName(error: unknown): string {
  if (!error || typeof error !== 'object') return ''
  if ('detail' in error) return errorCodeOf(error)
  return 'name' in error ? String(error.name) : ''
}

const isMissingDevice = (error: unknown) =>
  ['NotFoundError', 'OverconstrainedError'].includes(errorName(error))

export async function withDefaultDevice<T>(
  deviceId: string,
  capture: (deviceId: string) => Promise<T>,
): Promise<T> {
  try {
    return await capture(deviceId)
  } catch (error) {
    if (!deviceId || !isMissingDevice(error)) throw error
    return capture('')
  }
}

export function openInput(source: LocalInput, deviceId: string): Promise<MediaStream> {
  return withDefaultDevice(deviceId, (id) => {
    const constraint = id ? { deviceId: { exact: id } } : true
    return navigator.mediaDevices.getUserMedia({
      audio: source === 'mic' && constraint,
      video: source === 'camera' && constraint,
    })
  })
}

export function captureErrorMessage(
  source: LocalInput,
  error: unknown,
  fallback: Record<LocalInput, string>,
): string {
  const isMic = source === 'mic'
  if (errorName(error) === 'NotAllowedError')
    return isMic
      ? __('Microphone access is blocked. Allow it in your browser and system settings.')
      : __('Camera access is blocked. Allow it in your browser and system settings.')
  if (errorName(error) === 'NotReadableError')
    return isMic
      ? __('Could not start the microphone. Another app may be using it.')
      : __('Could not start the camera. Another app may be using it.')
  if (isMissingDevice(error)) return isMic ? __('No microphone found.') : __('No camera found.')
  return fallback[source]
}
