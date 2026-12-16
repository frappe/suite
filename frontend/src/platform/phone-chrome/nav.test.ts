import { describe, expect, it } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'

import { shellPhoneNavHidden, useHideShellPhoneNav } from '@/platform/phone-chrome'

describe('useHideShellPhoneNav', () => {
  it('hides the shell phone nav while a request is open and its condition holds', async () => {
    const wanted = ref(false)
    const first = effectScope()
    const second = effectScope()
    first.run(() => useHideShellPhoneNav(wanted))
    second.run(() => useHideShellPhoneNav())
    const seen = [shellPhoneNavHidden.value]

    second.stop()
    seen.push(shellPhoneNavHidden.value)

    wanted.value = true
    await nextTick()
    seen.push(shellPhoneNavHidden.value)

    first.stop()
    seen.push(shellPhoneNavHidden.value)

    expect(seen).toEqual([true, false, true, false])
  })
})
