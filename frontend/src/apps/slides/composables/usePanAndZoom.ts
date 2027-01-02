import {
  onBeforeUnmount,
  onMounted,
  ref,
  toValue,
  watch,
  type MaybeRefOrGetter,
  type Ref,
} from 'vue'

type Origin = {
  x: number
  y: number
}

type Transform = {
  origin: Origin
  scale: number
  translation: {
    x: number
    y: number
  }
}

export const usePanAndZoom = (
  containerElement: Ref<HTMLElement | null>,
  targetElement: Ref<HTMLElement | null>,
  initialScale: MaybeRefOrGetter<number> = 1,
) => {
  const allowPanAndZoom = ref(true)
  const baseScale = ref(toValue(initialScale))
  let moved = false

  const SCALE_SPEED = 0.8
  const TRANSLATE_SPEED = 0.8

  let origin: Origin, transformObj: Transform | null

  let initialX: number, initialY: number
  let initialMatrix = new DOMMatrix()
  let gestureMatrix = new DOMMatrix()

  let wheelTimeout: ReturnType<typeof setTimeout>

  const restingTransform = () => `matrix(${baseScale.value}, 0, 0, ${baseScale.value}, 0, 0)`
  const transform = ref(restingTransform())
  const transformOrigin = ref('0 0')

  const isPanningOrZooming = ref(false)

  const setOrigin = () => {
    if (!transformObj) return
    origin = {
      x: transformObj.origin.x - initialX,
      y: transformObj.origin.y - initialY,
    }
  }

  const startGesture = (containerEl: HTMLElement, targetEl: HTMLElement) => {
    moved = true
    const container = containerEl.getBoundingClientRect()
    initialX = container.left + targetEl.offsetLeft
    initialY = container.top + targetEl.offsetTop
    transform.value = ''
    isPanningOrZooming.value = true
    setOrigin()
    setGestureMatrix()
    applyMatrix()
  }

  const updateGesture = () => {
    limitScale()
    limitTranslation()
    setGestureMatrix()
    applyMatrix()
  }

  const endGesture = () => {
    limitScale()
    limitTranslation()
    setGestureMatrix()
    initialMatrix = gestureMatrix
    applyMatrix()
    isPanningOrZooming.value = false
  }

  const limitScale = () => {
    if (!transformObj) return
    const scale = Math.hypot(initialMatrix.a, initialMatrix.b)
    const currentScale = transformObj.scale * scale

    if (currentScale > 5 || currentScale < 0.5) {
      transformObj.scale = Math.max(0.5, Math.min(5, currentScale)) / scale
    }
  }

  const limitTranslation = () => {
    if (!transformObj) return
    const nextX = transformObj.translation.x + initialMatrix.e
    const nextY = transformObj.translation.y + initialMatrix.f

    const scale = Math.hypot(initialMatrix.a, initialMatrix.b)

    const ylimit = scale < 1 ? 500 * scale : 500
    if (nextY > ylimit) transformObj.translation.y = ylimit - initialMatrix.f
    else if (nextY < -ylimit) transformObj.translation.y = -ylimit - initialMatrix.f

    const xlimit = scale < 1 ? 800 * scale : 800
    if (nextX > xlimit) transformObj.translation.x = xlimit - initialMatrix.e
    else if (nextX < -xlimit) transformObj.translation.x = -xlimit - initialMatrix.e
  }

  const setGestureMatrix = () => {
    if (!transformObj) return
    const matrix = new DOMMatrix()
      .translate(origin.x, origin.y)
      .translate(transformObj.translation.x, transformObj.translation.y)
      .scale(transformObj.scale || 1)
      .translate(-origin.x, -origin.y)

    gestureMatrix = matrix.multiply(initialMatrix)
  }

  const applyMatrix = () => {
    transform.value = gestureMatrix.toString()
  }

  const setZoomTransform = (e: WheelEvent) => {
    if (!transformObj) return
    const dy = e.deltaY * SCALE_SPEED
    const factor = e.deltaY <= 0 ? 1 - dy / 100 : 1 / (1 + dy / 100)
    transformObj = {
      origin: { x: e.clientX, y: e.clientY },
      scale: transformObj.scale * factor,
      translation: transformObj.translation,
    }
  }

  const setPanTransform = (e: WheelEvent) => {
    if (!transformObj) return
    const dx = e.deltaX * TRANSLATE_SPEED
    const dy = e.deltaY * TRANSLATE_SPEED
    transformObj = {
      origin: { x: e.clientX, y: e.clientY },
      scale: transformObj.scale,
      translation: {
        x: transformObj.translation.x - dx,
        y: transformObj.translation.y - dy,
      },
    }
  }

  const handlePanAndZoom = (e: WheelEvent) => {
    e.preventDefault()
    if (!containerElement.value || !targetElement.value) return

    if (!transformObj) {
      transformObj = {
        origin: { x: e.clientX, y: e.clientY },
        scale: 1,
        translation: { x: 0, y: 0 },
      }
      startGesture(containerElement.value, targetElement.value)
    }

    if (e.ctrlKey) {
      setZoomTransform(e)
    } else {
      setPanTransform(e)
    }

    updateGesture()

    if (wheelTimeout) window.clearTimeout(wheelTimeout)
    wheelTimeout = setTimeout(() => {
      endGesture()
      transformObj = null
    }, 500)
  }

  const addPanAndZoom = () => {
    if (!containerElement.value || !targetElement.value) return
    initialMatrix = new DOMMatrix().scale(baseScale.value)
    gestureMatrix = new DOMMatrix()
    containerElement.value.addEventListener('wheel', handlePanAndZoom, {
      passive: false,
    })
  }

  const removePanAndZoom = () => {
    if (!containerElement.value) return
    if (wheelTimeout) window.clearTimeout(wheelTimeout)
    transformObj = null
    isPanningOrZooming.value = false
    moved = false
    baseScale.value = toValue(initialScale)
    transform.value = restingTransform()
    transformOrigin.value = '0 0'
    containerElement.value.removeEventListener('wheel', handlePanAndZoom)
  }

  watch(
    () => allowPanAndZoom.value,
    (value: boolean) => {
      if (value) addPanAndZoom()
      else removePanAndZoom()
    },
  )

  watch(
    () => toValue(initialScale),
    (scale) => {
      if (moved) return
      baseScale.value = scale
      initialMatrix = new DOMMatrix().scale(scale)
      transform.value = restingTransform()
    },
  )

  onMounted(() => {
    if (allowPanAndZoom.value) addPanAndZoom()
  })

  onBeforeUnmount(() => {
    removePanAndZoom()
  })

  return {
    baseScale,
    transform,
    transformOrigin,
    allowPanAndZoom,
    isPanningOrZooming,
  }
}
