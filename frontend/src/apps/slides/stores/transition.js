import { transitionKey as getTransitionKey } from '@/apps/slides/utils/transitionKey'

import { editSlideCommand } from './commands'

const SETTINGS = ['transition', 'transitionDuration', 'fadeUnmatchedElements']

// all three move together, so an undo restores the whole transition
function getCommandsToSetTransition(slide, settings) {
  if (SETTINGS.every((property) => slide[property] == settings[property])) {
    return []
  }

  return SETTINGS.map((property) =>
    editSlideCommand({
      slideId: slide.clientId,
      property,
      oldValue: slide[property],
      newValue: settings[property],
    }),
  )
}

export { getTransitionKey, getCommandsToSetTransition }
