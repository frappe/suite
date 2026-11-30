import { toast } from 'frappe-ui'
import { computed, ref } from 'vue'

import { translate as __ } from '@/platform/translation'

import { getBorderInset, getCoverCrop, isFullRect } from '../utils/cropGeometry'
import { getAttachmentUrl } from '../utils/mediaUploads'
import { batchCommand, editElementCommand } from './commands'
import {
  activeElement,
  ensureExplicitHeight,
  getNaturalAspectRatio,
  pendingShapeType,
} from './element'
import { commandHistory } from './historyMeta'
import { commitInteraction, resetInteractionOffset } from './interaction'
import { currentSlide, slides } from './slide'

const cropElementId = ref(null)
const draftCrop = ref(null)
const initialCrop = ref(null)

const inCropMode = computed(() => cropElementId.value != null)

const cropElement = computed(() =>
  currentSlide.value?.elements.find((el) => el.id == cropElementId.value),
)

const probeNaturalAspect = async (element) => {
  try {
    return await getNaturalAspectRatio(getAttachmentUrl(element.src))
  } catch {
    toast.error(__('Could not load the image'))
  }
}

const startCrop = async (element) => {
  if (!element || element.type != 'image' || element.locked) return

  ensureExplicitHeight(element)
  if (!element.height) return

  pendingShapeType.value = null

  let crop = element.crop
  if (!crop) {
    const inset = getBorderInset(element)
    const frameAspect = (element.width - 2 * inset) / (element.height - 2 * inset)
    const naturalAspect = await probeNaturalAspect(element)
    if (naturalAspect == null) return
    if (activeElement.value?.id != element.id) return
    crop = getCoverCrop(naturalAspect, frameAspect)
  }

  draftCrop.value = { ...crop }
  initialCrop.value = { ...crop }
  cropElementId.value = element.id
}

const cancelCrop = () => {
  if (inCropMode.value) resetInteractionOffset()

  cropElementId.value = null
  draftCrop.value = null
  initialCrop.value = null
}

const cropsEqual = (a, b) => {
  if (!a || !b) return !a && !b
  return a.x == b.x && a.y == b.y && a.width == b.width && a.height == b.height
}

const commitCrop = () => {
  const element = cropElement.value
  if (!element) return cancelCrop()

  const newCrop = isFullRect(draftCrop.value) ? undefined : draftCrop.value

  if (cropsEqual(draftCrop.value, initialCrop.value)) return cancelCrop()
  if (cropsEqual(element.crop, newCrop)) return cancelCrop()

  const command = editElementCommand({
    slideId: currentSlide.value.clientId,
    elementIds: [element.id],
    property: 'crop',
    oldValue: element.crop,
    newValue: newCrop,
  })

  commitInteraction([command])
  cancelCrop()
}

const resetImageCrop = async (element) => {
  if (!element?.crop) return

  const naturalAspect = await probeNaturalAspect(element)
  if (naturalAspect == null) return

  const slide = slides.value.find((s) => s.elements.includes(element))
  if (!slide) return

  const inset = getBorderInset(element)
  const newHeight = (element.width - 2 * inset) / naturalAspect + 2 * inset

  const slideId = slide.clientId
  const commands = [
    editElementCommand({
      slideId,
      elementIds: [element.id],
      property: 'crop',
      oldValue: element.crop,
      newValue: undefined,
    }),
    editElementCommand({
      slideId,
      elementIds: [element.id],
      property: 'height',
      oldValue: element.height,
      newValue: newHeight,
    }),
  ]

  commandHistory.execute(batchCommand({ slideId, elementIds: [element.id], commands }))
}

export { inCropMode, cropElement, draftCrop, startCrop, commitCrop, cancelCrop, resetImageCrop }
