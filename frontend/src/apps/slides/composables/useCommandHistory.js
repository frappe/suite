import { computed, ref } from 'vue'

import { isBlockedByLock } from '@/apps/slides/stores/commands'
import { askLivePush, endLiveStep, isLive, redoLive, undoLive } from '@/apps/slides/stores/liveDeck'

const COALESCE_WINDOW = 500
const MAX_HISTORY = 200

export const useCommandHistory = (state, historyMeta = {}) => {
  const actionOrder = historyMeta.actionOrder
  const actions = historyMeta.actions

  const prevCommands = ref([])
  const nextCommands = ref([])

  let lastRecordedAt = 0

  const canUndo = computed(() => prevCommands.value.length > 0)
  const canRedo = computed(() => nextCommands.value.length > 0)

  const getActionSequence = (commandKey, operation) => {
    const op = operation === 'redo' ? 'execute' : operation
    return actionOrder[op]?.[commandKey]
  }

  const executeAction = (action, command, operation) => {
    switch (action) {
      case 'execute':
        command.execute(state.value)
        break
      case 'undo':
        command.undo(state.value)
        break
      default:
        actions[action]?.(action, command, operation)
        break
    }
  }

  const canCoalesce = (command, top, forceCoalesce) => {
    if (!command.coalesceKey || command.coalesceKey !== top?.coalesceKey) return false
    if ((command.commands?.length ?? 0) !== (top.commands?.length ?? 0)) return false
    if (!lastRecordedAt) return false
    return forceCoalesce || Date.now() - lastRecordedAt <= COALESCE_WINDOW
  }

  const isUnchanged = (command) =>
    (command.commands ?? [command]).every((c) => c.oldValue === c.newValue)

  const record = (command, { forceCoalesce } = {}) => {
    if (isLive()) {
      if (!command.coalesceKey) {
        endLiveStep()
      }

      return askLivePush()
    }

    const top = prevCommands.value.at(-1)

    if (canCoalesce(command, top, forceCoalesce)) {
      top.coalesceWith(command)
      if (isUnchanged(top)) {
        prevCommands.value.pop()
        lastRecordedAt = 0
      } else {
        lastRecordedAt = Date.now()
      }
    } else {
      prevCommands.value.push(command)
      if (prevCommands.value.length > MAX_HISTORY) prevCommands.value.shift()
      lastRecordedAt = Date.now()
    }

    nextCommands.value = []

    askLivePush()
  }

  const execute = (command) => {
    if (isBlockedByLock(command, state.value)) return

    const sequence = getActionSequence(command.key, 'execute')
    for (const action of sequence) {
      executeAction(action, command, 'execute')
    }

    record(command)
  }

  const undo = () => {
    if (isLive()) {
      return undoLive()
    }

    if (!canUndo.value) return

    const command = prevCommands.value.pop()

    const sequence = getActionSequence(command.key, 'undo')
    for (const action of sequence) {
      executeAction(action, command, 'undo')
    }

    nextCommands.value.push(command)
    lastRecordedAt = 0

    askLivePush()
  }

  const redo = () => {
    if (isLive()) {
      return redoLive()
    }

    if (!canRedo.value) return

    const command = nextCommands.value.pop()

    const sequence = getActionSequence(command.key, 'redo')
    for (const action of sequence) {
      executeAction(action, command, 'redo')
    }

    prevCommands.value.push(command)
    lastRecordedAt = 0

    askLivePush()
  }

  const clearHistory = () => {
    prevCommands.value = []
    nextCommands.value = []
    lastRecordedAt = 0
  }

  return {
    canUndo,
    canRedo,
    execute,
    record,
    undo,
    redo,
    clearHistory,
  }
}
