import { onScopeDispose, readonly, ref, watch, type Ref } from 'vue'

const ARRANGE_MS = 420
const RESIZE_IDLE_MS = 120
const JUMP_PX = 64

interface StageMotionInput {
  width: Ref<number>
  height: Ref<number>
  signature: Ref<string>
}

export function useStageMotion({ width, height, signature }: StageMotionInput) {
  const isFollowing = ref(true)
  let arrangedAt = -Infinity
  let idle: ReturnType<typeof setTimeout> | undefined

  watch([signature, width, height], ([arrangement, w, h], [before, oldW, oldH]) => {
    const isJump = Math.max(Math.abs(w - oldW), Math.abs(h - oldH)) > JUMP_PX
    if (before && (arrangement !== before || isJump)) {
      arrangedAt = performance.now()
      isFollowing.value = false
      return
    }
    if (performance.now() - arrangedAt < ARRANGE_MS) return
    isFollowing.value = true
    clearTimeout(idle)
    idle = setTimeout(() => (isFollowing.value = false), RESIZE_IDLE_MS)
  })
  onScopeDispose(() => clearTimeout(idle))

  return { isFollowing: readonly(isFollowing) }
}
