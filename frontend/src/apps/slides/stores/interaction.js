import { computed, nextTick, reactive, ref } from 'vue'

import {
  containsPoint,
  detachMovedEnds,
  getBoundTargetIds,
  routeConnector,
} from '@/apps/slides/utils/connectors'
import { normalizeRotation } from '@/apps/slides/utils/helpers'
import { rescaleColumnWidths } from '@/apps/slides/utils/tableWidths'

import { batchCommand, editElementCommand } from './commands'
import { activeElementIds, activeElements, cropSelectionToFitContent } from './element'
import { getElementDiv } from './elementRegistry'
import { commandHistory } from './historyMeta'
import { getRaiseAboveCommands } from './placement'
import { currentSlide } from './slide'

const interactionOffset = reactive({ left: 0, top: 0, width: 0, height: 0 })

const rotationDelta = ref(0)

/** @type {import('vue').Ref<import('@/apps/slides/types').ConnectorEnd | null>} */
const bindPreview = ref(null)

/** @type {import('vue').Ref<import('@/apps/slides/types').ConnectorConfig | null>} */
const pendingConnector = ref(null)

/** @type {import('vue').Ref<Array<{ x: number, y: number }> | null>} */
const pendingPoints = ref(null)

const isRotatable = (element) => ['shape', 'image'].includes(element.type)

const getTargetBox = (elementId) => {
  const element = currentSlide.value?.elements.find((el) => el.id === elementId)
  if (!element) return null

  const div = getElementDiv(element.id)
  const box = {
    left: element.left,
    top: element.top,
    width: element.width || div?.offsetWidth || 0,
    height: element.height || div?.offsetHeight || 0,
    rotation: isRotatable(element) ? element.rotation || 0 : 0,
    shapeType: element.shapeType,
  }
  if (!activeElementIds.value.includes(element.id)) return box

  box.left += interactionOffset.left
  box.top += interactionOffset.top
  box.width += interactionOffset.width
  box.height += interactionOffset.height
  if (isRotatable(element)) box.rotation += rotationDelta.value
  return box
}

const getBindableAt = (point, excludeIds) => {
  const hits = currentSlide.value.elements.filter(
    (element) => !excludeIds.includes(element.id) && element.shapeType !== 'line',
  )
  const target = hits
    .sort((a, b) => (b.zIndex || 1) - (a.zIndex || 1))
    .find((element) => containsPoint(getTargetBox(element.id), point))
  return target ? { elementId: target.id, box: getTargetBox(target.id) } : null
}

const hasLiveGesture = () =>
  interactionOffset.left ||
  interactionOffset.top ||
  interactionOffset.width ||
  interactionOffset.height ||
  rotationDelta.value

const followerGeometry = computed(() => {
  /** @type {Record<string, import('@/apps/slides/types').RoutedConnectorBox>} */
  const geometry = {}
  if (!hasLiveGesture()) return geometry

  const active = activeElementIds.value
  currentSlide.value?.elements.forEach((element) => {
    const { connector } = element
    if (!connector) return

    const boundIds = getBoundTargetIds(connector)
    if (!boundIds.some((id) => active.includes(id))) return
    if (active.includes(element.id) && boundIds.every((id) => active.includes(id))) return

    geometry[element.id] = routeConnector(
      element,
      connector.start && getTargetBox(connector.start.elementId),
      connector.end && getTargetBox(connector.end.elementId),
    )
  })
  return geometry
})

const getGeometryCommands = (element, geometry) =>
  Object.entries(geometry)
    .filter(([property, value]) => value != element[property])
    .map(([property, value]) =>
      editElementCommand({
        slideId: currentSlide.value.clientId,
        elementIds: [element.id],
        property,
        oldValue: element[property],
        newValue: value,
        bypassLock: true,
      }),
    )

const getFollowerCommands = (movedBoxes) => {
  const commands = []
  currentSlide.value.elements.forEach((element) => {
    const { connector } = element
    if (!connector) return
    if (!getBoundTargetIds(connector).some((id) => movedBoxes[id])) return

    const boxFor = (end) => end && { ...getTargetBox(end.elementId), ...movedBoxes[end.elementId] }
    commands.push(
      ...getGeometryCommands(
        element,
        routeConnector(element, boxFor(connector.start), boxFor(connector.end)),
      ),
    )
  })
  return commands
}

let turnedFixedId = null

const markTurnedFixed = (elementId) => {
  turnedFixedId = elementId
}

const getColumnRescale = (element) => {
  if (element.type !== 'table' || !interactionOffset.width || !element.width) return null

  const ratio = (element.width + interactionOffset.width) / element.width
  return rescaleColumnWidths(element.content, ratio)
}

const commitInteraction = (extraCommands = []) => {
  const commands = []
  let rescaled = false
  const followers = followerGeometry.value

  activeElements.value.forEach((element) => {
    if (followers[element.id]) return

    const addCommand = (property, oldValue, newValue) => {
      if (newValue == oldValue) return
      commands.push(
        editElementCommand({
          slideId: currentSlide.value.clientId,
          elementIds: [element.id],
          property,
          oldValue,
          newValue,
        }),
      )
    }

    const rescale = getColumnRescale(element)

    ;['left', 'top', 'width', 'height'].forEach((key) => {
      const turnedFixed = key === 'width' && element.id === turnedFixedId
      if (!interactionOffset[key] && !turnedFixed) return

      const resized = element[key] + interactionOffset[key]
      const oldValue = turnedFixed ? null : element[key]
      addCommand(key, oldValue, key === 'width' && rescale ? rescale.width : resized)
    })

    if (rescale) {
      addCommand('content', element.content, rescale.content)
      rescaled = true
    }

    const rotation = element.rotation || 0
    if (rotationDelta.value && isRotatable(element)) {
      addCommand('rotation', rotation, normalizeRotation(rotation + rotationDelta.value))
    }

    if (pendingPoints.value) addCommand('points', element.points, pendingPoints.value)

    if (pendingConnector.value) {
      addCommand('connector', element.connector, pendingConnector.value)
      commands.push(...getRaiseAboveCommands(element.id, getBoundTargetIds(pendingConnector.value)))
    } else if (
      element.connector &&
      !getBoundTargetIds(element.connector).every((id) => activeElementIds.value.includes(id))
    ) {
      const box = {
        left: element.left + interactionOffset.left,
        top: element.top + interactionOffset.top,
        width: element.width + interactionOffset.width,
        rotation: normalizeRotation(rotation + rotationDelta.value),
      }
      const detached = detachMovedEnds(element, box)
      if (detached) addCommand('connector', element.connector, detached)
    }
  })

  currentSlide.value.elements.forEach((element) => {
    if (followers[element.id]) commands.push(...getGeometryCommands(element, followers[element.id]))
  })

  commands.push(...extraCommands)

  if (commands.length) {
    commandHistory.execute(
      batchCommand({
        slideId: currentSlide.value.clientId,
        elementIds: activeElementIds.value,
        commands,
        skipJumpOnExecute: true,
      }),
    )
  }

  resetInteractionOffset()
  rotationDelta.value = 0
  bindPreview.value = null
  pendingConnector.value = null
  pendingPoints.value = null

  if (rescaled) nextTick(() => cropSelectionToFitContent(activeElementIds.value))
}

const resetInteractionOffset = () => {
  interactionOffset.left = 0
  interactionOffset.top = 0
  interactionOffset.width = 0
  interactionOffset.height = 0
  turnedFixedId = null
}

export {
  interactionOffset,
  rotationDelta,
  bindPreview,
  pendingConnector,
  pendingPoints,
  getTargetBox,
  getBindableAt,
  followerGeometry,
  getFollowerCommands,
  commitInteraction,
  resetInteractionOffset,
  markTurnedFixed,
}
