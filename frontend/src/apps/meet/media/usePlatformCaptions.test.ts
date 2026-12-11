import { toast } from 'frappe-ui'
import { expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref, shallowRef } from 'vue'

import type { MediaSnapshot, PlatformSession } from './platformSdk'
import { usePlatformCaptions } from './usePlatformCaptions'

vi.mock('frappe-ui', () => ({ toast: { error: vi.fn() } }))

function fixture() {
  const snapshot = shallowRef<MediaSnapshot>({
    state: 'joined',
    participants: [],
    publications: [],
    remoteTracks: [],
    localTracks: {},
    visibleCameraLimit: 16,
    captions: { enabled: false, items: [], sources: {} },
  })
  const toggle = vi.fn(async (enabled: boolean) => {
    snapshot.value = { ...snapshot.value, captions: { enabled, items: [], sources: {} } }
    return { enabled }
  })
  const client = shallowRef<PlatformSession>({
    getSnapshot: () => snapshot.value,
    subscribe: () => () => {},
    join: vi.fn(),
    leave: vi.fn(),
    setSource: vi.fn(),
    selectDevice: vi.fn(),
    selectSpeaker: vi.fn(),
    setReceiverDemand: vi.fn(),
    speakerSupported: false,
    toggleCaptions: toggle,
  })
  const admitted = ref(true)
  const scope = effectScope()
  const captions = scope.run(() => usePlatformCaptions(client, snapshot, () => admitted.value))!
  return { client, snapshot, toggle, admitted, captions, stop: () => scope.stop() }
}

it('scopes captions to the admitted attendee and restores their subscription on reconnect', async () => {
  const { snapshot, toggle, admitted, captions, stop } = fixture()
  try {
    admitted.value = false
    expect(captions.areCaptionsAvailable.value).toBe(false)
    await captions.toggleCaptions()
    expect(toggle).not.toHaveBeenCalled()
    admitted.value = true
    expect(captions.isCaptionsEnabled.value).toBe(false)
    await captions.toggleCaptions()
    expect(captions.isCaptionsEnabled.value).toBe(true)

    const partial = {
      id: 'line',
      connection: 'peer',
      displayName: 'Avery',
      text: 'Good',
      final: false,
    }
    snapshot.value = {
      ...snapshot.value,
      captions: { enabled: true, items: [partial], sources: { mic: 'ready' } },
    }
    await nextTick()
    expect(captions.captionLines.value).toEqual([
      { id: 'line', participantId: 'peer', participantName: 'Avery', text: 'Good', isFinal: false },
    ])
    snapshot.value = {
      ...snapshot.value,
      captions: {
        enabled: true,
        items: [{ ...partial, text: 'Good morning.', final: true }],
        sources: { mic: 'ready' },
      },
    }
    await nextTick()
    expect(captions.captionLines.value).toHaveLength(1)
    expect(captions.captionLines.value[0]).toMatchObject({ id: 'line', isFinal: true })

    snapshot.value = { ...snapshot.value, state: 'closed', captions: undefined }
    await nextTick()
    snapshot.value = { ...snapshot.value, state: 'joined' }
    await nextTick()
    expect(toggle.mock.calls).toEqual([[true], [true]])
    await captions.toggleCaptions()
    expect(captions.isCaptionsEnabled.value).toBe(false)
    expect(captions.captionLines.value[0]).toMatchObject({ id: 'line', isFinal: true })
    admitted.value = false
    expect(captions.captionLines.value).toEqual([])
  } finally {
    stop()
  }
})

it('reports capacity and refuses an encrypted subscription', async () => {
  const { snapshot, toggle, captions, stop } = fixture()
  vi.mocked(toast.error).mockClear()
  try {
    toggle.mockRejectedValueOnce(Object.assign(new Error(), { code: 'captions_encrypted' }))
    await captions.toggleCaptions()
    expect(captions.isCaptionsEnabled.value).toBe(false)
    expect(toast.error).toHaveBeenCalledWith(
      'Captions are unavailable in end-to-end encrypted calls.',
    )

    await captions.toggleCaptions()
    snapshot.value = {
      ...snapshot.value,
      captions: { enabled: true, items: [], sources: { mic: 'capacity' } },
    }
    await nextTick()
    expect(toast.error).toHaveBeenCalledWith('Live captions are at capacity.')
    snapshot.value = {
      ...snapshot.value,
      captions: { enabled: true, items: [], sources: { mic: 'unavailable' } },
    }
    await nextTick()
    expect(toast.error).toHaveBeenCalledWith('Live captions are temporarily unavailable.')
  } finally {
    stop()
  }
})

it('lets a replacement call toggle while the previous request settles', async () => {
  const { client, snapshot, toggle, captions, stop } = fixture()
  const previous = Promise.withResolvers<{ enabled: boolean }>()
  try {
    toggle.mockReturnValueOnce(previous.promise)
    const oldRequest = captions.toggleCaptions()
    const toggleReplacement = vi.fn(async (enabled: boolean) => {
      snapshot.value = { ...snapshot.value, captions: { enabled, items: [], sources: {} } }
      return { enabled }
    })

    client.value = { ...client.value, toggleCaptions: toggleReplacement }
    await captions.toggleCaptions()
    expect(toggleReplacement).toHaveBeenCalledWith(true)

    previous.resolve({ enabled: true })
    await oldRequest
    expect(captions.isCaptionsEnabled.value).toBe(true)
    await captions.toggleCaptions()
    expect(toggleReplacement).toHaveBeenLastCalledWith(false)
  } finally {
    stop()
  }
})

it('unsubscribes active captions when availability turns off mid-call', async () => {
  const { toggle, admitted, captions, stop } = fixture()
  try {
    await captions.toggleCaptions()
    expect(captions.isCaptionsEnabled.value).toBe(true)
    admitted.value = false
    expect(captions.areCaptionsAvailable.value).toBe(false)
    expect(captions.isCaptionsEnabled.value).toBe(false)
    expect(toggle.mock.calls).toEqual([[true], [false]])
  } finally {
    stop()
  }
})
