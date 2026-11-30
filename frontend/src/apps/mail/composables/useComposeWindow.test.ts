import { afterEach, describe, expect, it } from 'vitest'
import { effectScope, nextTick, ref, type EffectScope } from 'vue'

import {
  claimComposeWindow,
  closeComposeWindow,
  composeWindowDraft,
  isComposeWindowOpen,
} from './useComposeWindow'

const scopes: EffectScope[] = []

const composer = (open: boolean, draftId?: string) => {
  const show = ref<boolean | undefined>(open)
  const scope = effectScope()
  scopes.push(scope)
  scope.run(() => claimComposeWindow(show, draftId ? () => draftId : undefined))
  return { show, unmount: () => scope.stop() }
}

afterEach(() => {
  while (scopes.length) scopes.pop()!.stop()
})

describe('claimComposeWindow', () => {
  it('claims the window when it mounts already open', () => {
    composer(true)
    expect(isComposeWindowOpen()).toBe(true)
  })

  it('leaves the window alone when it mounts closed', () => {
    composer(false)
    expect(isComposeWindowOpen()).toBe(false)
  })

  it('hands the window to the composer that opens last', async () => {
    const first = composer(true)
    const second = composer(true)
    await nextTick()

    expect(first.show.value).toBe(false)
    expect(second.show.value).toBe(true)
  })

  it('releases the window when the composer closes', async () => {
    const only = composer(true)
    only.show.value = false
    await nextTick()

    expect(isComposeWindowOpen()).toBe(false)
  })

  it('releases the window when an open composer unmounts', () => {
    composer(true).unmount()
    expect(isComposeWindowOpen()).toBe(false)
  })

  it('does not release a window another composer has since taken', async () => {
    const first = composer(true)
    const second = composer(true)
    await nextTick()
    first.unmount()

    expect(isComposeWindowOpen()).toBe(true)
    expect(second.show.value).toBe(true)
  })
})

describe('closeComposeWindow', () => {
  it('names the id of the draft the window is holding', () => {
    composer(true, 'draft-7')
    expect(composeWindowDraft()).toBe('draft-7')
  })

  it('names nothing once the window is closed', async () => {
    const only = composer(true, 'draft-7')
    only.show.value = false
    await nextTick()

    expect(composeWindowDraft()).toBeUndefined()
  })

  it('gives the window up, so the thread can take the draft', () => {
    const only = composer(true, 'draft-7')

    expect(closeComposeWindow()).toBe(true)
    expect(only.show.value).toBe(false)
  })

  it('reports nothing to close when no composer is open', () => {
    expect(closeComposeWindow()).toBe(false)
  })
})
