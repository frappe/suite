import { fromPartial } from '@total-typescript/shoehorn'
import { toast } from 'frappe-ui'
import { expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref, shallowRef } from 'vue'

import { callSnapshot } from './callFixtures'
import type { Call, CallSnapshot } from './sdk'
import { useCaptions } from './useCaptions'

vi.mock('frappe-ui', () => ({ toast: { error: vi.fn() } }))

function fixture() {
  const snapshot = shallowRef<CallSnapshot>(callSnapshot())
  const caption = (captions: Partial<CallSnapshot['captions']>) => {
    snapshot.value = { ...snapshot.value, captions: { enabled: true, lines: [], ...captions } }
  }
  const actions = () => {
    const toggle = vi.fn(async (enabled: boolean) => caption({ enabled }))
    const call = fromPartial<Call>({
      captions: { enable: () => toggle(true), disable: () => toggle(false) },
    })
    return { toggle, call }
  }
  const { toggle, call } = actions()
  const client = shallowRef(call)
  const admitted = ref(true)
  const scope = effectScope()
  const captions = scope.run(() => useCaptions(client, snapshot, () => admitted.value))!
  return { actions, client, caption, toggle, admitted, captions, stop: () => scope.stop() }
}

it('scopes captions to the admitted attendee and keeps what was said', async () => {
  const { caption, toggle, admitted, captions, stop } = fixture()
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
      participantId: 'peer',
      userId: 'avery',
      name: 'Avery',
      text: 'Good',
      isFinal: false,
    }
    caption({ lines: [partial] })
    await nextTick()
    expect(captions.captionLines.value).toEqual([
      { id: 'line', participantId: 'peer', participantName: 'Avery', text: 'Good', isFinal: false },
    ])
    caption({ lines: [{ ...partial, text: 'Good morning.', isFinal: true }] })
    await nextTick()
    expect(captions.captionLines.value).toHaveLength(1)
    expect(captions.captionLines.value[0]).toMatchObject({ id: 'line', isFinal: true })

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
  const { caption, toggle, captions, stop } = fixture()
  vi.mocked(toast.error).mockClear()
  try {
    toggle.mockRejectedValueOnce(Object.assign(new Error(), { code: 'captions_encrypted' }))
    await captions.toggleCaptions()
    expect(captions.isCaptionsEnabled.value).toBe(false)
    expect(toast.error).toHaveBeenCalledWith(
      'Captions are unavailable in end-to-end encrypted calls.',
    )

    await captions.toggleCaptions()
    caption({ problem: 'capacity' })
    await nextTick()
    expect(toast.error).toHaveBeenCalledWith('Live captions are at capacity.')
    caption({ problem: 'unavailable' })
    await nextTick()
    expect(toast.error).toHaveBeenCalledWith('Live captions are temporarily unavailable.')
  } finally {
    stop()
  }
})

it('lets a replacement call toggle while the previous request settles', async () => {
  const { actions, client, toggle, captions, stop } = fixture()
  const previous = Promise.withResolvers<void>()
  try {
    toggle.mockReturnValueOnce(previous.promise)
    const oldRequest = captions.toggleCaptions()
    const { toggle: toggleReplacement, call } = actions()
    client.value = call
    await captions.toggleCaptions()
    expect(toggleReplacement).toHaveBeenCalledWith(true)

    previous.resolve()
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
