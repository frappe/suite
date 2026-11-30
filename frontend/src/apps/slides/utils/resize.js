import { normalizeRotation } from './helpers'

const MIN_SIZE = {
  text: { width: 7, height: 7 },
  shape: { width: 10, height: 16 },
  image: { width: 20, height: 20 },
  video: { width: 20, height: 20 },
  default: { width: 10, height: 16 },
}

export const getMinSizeForElement = (type) => MIN_SIZE[type] ?? MIN_SIZE.default

export const isAspectLocked = (type) => type === 'image' || type === 'video'

const addVectors = (a, b) => ({ x: a.x + b.x, y: a.y + b.y })
const subtractVectors = (a, b) => ({ x: a.x - b.x, y: a.y - b.y })
const scaleVector = (v, factor) => ({ x: v.x * factor, y: v.y * factor })
const getLength = (v) => Math.hypot(v.x, v.y)
const getMidpoint = (a, b) => scaleVector(addVectors(a, b), 0.5)
const getAngle = (v) => (Math.atan2(v.y, v.x) * 180) / Math.PI

const getUnitVector = (v) => {
  const length = getLength(v)
  if (!length) return { x: 1, y: 0 }
  return scaleVector(v, 1 / length)
}

export const getRotatedVector = (v, degrees) => {
  const radians = (degrees * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  return { x: v.x * cos - v.y * sin, y: v.x * sin + v.y * cos }
}

const getCenter = (box) => ({ x: box.left + box.width / 2, y: box.top + box.height / 2 })

const getBoxFromCenter = (center, width, height) => ({
  width,
  height,
  left: center.x - width / 2,
  top: center.y - height / 2,
})

export const getRotatedBoundingBox = (box, degrees) => {
  const radians = (degrees * Math.PI) / 180
  const cos = Math.abs(Math.cos(radians))
  const sin = Math.abs(Math.sin(radians))

  const width = box.width * cos + box.height * sin
  const height = box.width * sin + box.height * cos

  return getBoxFromCenter(getCenter(box), width, height)
}

const FIXED_SIGN = {
  right: { x: -1, y: 0 },
  left: { x: 1, y: 0 },
  bottom: { x: 0, y: -1 },
  top: { x: 0, y: 1 },
  'bottom-right': { x: -1, y: -1 },
  'bottom-left': { x: 1, y: -1 },
  'top-right': { x: -1, y: 1 },
  'top-left': { x: 1, y: 1 },
}

const getResizedSide = (startLength, fixedSign, movementAlongAxis, minLength) => {
  if (!fixedSign) return startLength

  const resized = startLength - fixedSign * movementAlongAxis
  return Math.max(minLength, resized)
}

const getCenterShift = (fixedSign, startBox, width, height) => ({
  x: (-fixedSign.x * (width - startBox.width)) / 2,
  y: (-fixedSign.y * (height - startBox.height)) / 2,
})

const getDominantScale = (start, width, height) => {
  const scaleX = width / start.width
  const scaleY = height / start.height
  return Math.abs(scaleX - 1) >= Math.abs(scaleY - 1) ? scaleX : scaleY
}

export const getResizedBox = (start, handle, cursorMovement, options = {}) => {
  const { lockAspect = true, clampMinSize = true, keepAspect = false, fromCenter = false } = options

  const fixedSign = FIXED_SIGN[handle]
  if (!fixedSign) return null

  const minSize = clampMinSize ? getMinSizeForElement(start.type) : { width: 0, height: 0 }
  const movementInLocalAxes = getRotatedVector(cursorMovement, -start.rotation)
  const movementScale = fromCenter ? 2 : 1

  let width = getResizedSide(
    start.width,
    fixedSign.x,
    movementInLocalAxes.x * movementScale,
    minSize.width,
  )
  let height = getResizedSide(
    start.height,
    fixedSign.y,
    movementInLocalAxes.y * movementScale,
    minSize.height,
  )

  const isCornerHandle = fixedSign.x !== 0 && fixedSign.y !== 0
  if (keepAspect) {
    const scale = getDominantScale(start, width, height)
    width = Math.max(minSize.width, start.width * scale)
    height = Math.max(minSize.height, start.height * scale)
  } else if (lockAspect && isAspectLocked(start.type) && isCornerHandle) {
    height = width * (start.height / start.width)
  }

  const centerShiftInLocalAxes = fromCenter
    ? { x: 0, y: 0 }
    : getCenterShift(fixedSign, start, width, height)
  const centerShiftInScreenAxes = getRotatedVector(centerShiftInLocalAxes, start.rotation)

  const newCenter = addVectors(getCenter(start), centerShiftInScreenAxes)

  return getBoxFromCenter(newCenter, width, height)
}

export const getResizedTextBox = (start, handle, cursorMovement) => {
  const minWidth = getMinSizeForElement(start.type).width
  const { left, top, height } = start

  if (handle === 'text-right') {
    const width = Math.max(minWidth, start.width + cursorMovement.x)
    return { left, top, width, height }
  }

  const width = Math.max(minWidth, start.width - cursorMovement.x)
  const rightEdge = left + start.width
  return { left: rightEdge - width, top, width, height }
}

const getLineEndpoints = (box) => {
  const center = getCenter(box)
  const centerToRightEnd = getRotatedVector({ x: box.width / 2, y: 0 }, box.rotation)

  return {
    leftEnd: subtractVectors(center, centerToRightEnd),
    rightEnd: addVectors(center, centerToRightEnd),
  }
}

const getClampedEnd = (fixedEnd, cursorTarget, minLength) => {
  const span = subtractVectors(cursorTarget, fixedEnd)
  if (getLength(span) >= minLength) return cursorTarget

  const direction = getUnitVector(span)
  return addVectors(fixedEnd, scaleVector(direction, minLength))
}

export const snapToNearest45 = (origin, point) => {
  const span = subtractVectors(point, origin)
  const length = getLength(span)
  const step = Math.PI / 4
  const angle = Math.round(Math.atan2(span.y, span.x) / step) * step
  return { x: origin.x + length * Math.cos(angle), y: origin.y + length * Math.sin(angle) }
}

export const getResizedLine = (start, handle, cursorMovement, { snapAngle = false } = {}) => {
  const minLength = getMinSizeForElement(start.type).width

  const { leftEnd, rightEnd } = getLineEndpoints(start)

  const grabbingRightEnd = handle === 'line-right'
  const fixedEnd = grabbingRightEnd ? leftEnd : rightEnd
  const grabbedEnd = grabbingRightEnd ? rightEnd : leftEnd

  const rawTarget = addVectors(grabbedEnd, cursorMovement)
  const cursorTarget = snapAngle ? snapToNearest45(fixedEnd, rawTarget) : rawTarget
  const newEnd = getClampedEnd(fixedEnd, cursorTarget, minLength)

  const newLeftEnd = grabbingRightEnd ? fixedEnd : newEnd
  const newRightEnd = grabbingRightEnd ? newEnd : fixedEnd

  const lineVector = subtractVectors(newRightEnd, newLeftEnd)
  const center = getMidpoint(newLeftEnd, newRightEnd)

  return {
    ...getBoxFromCenter(center, getLength(lineVector), start.height),
    rotation: normalizeRotation(getAngle(lineVector)),
  }
}
