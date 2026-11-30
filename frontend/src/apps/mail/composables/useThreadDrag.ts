import { FolderInput } from 'lucide-vue-next'
import { computed, h, ref, render } from 'vue'

const threadIds = ref<string[]>([])

const filedIn = ref<string[]>([])

const overMailbox = ref('')

const setDragChip = (e: DragEvent, count: number) => {
  if (!e.dataTransfer) return

  const chip = document.createElement('div')
  chip.className =
    'bg-surface-gray-10 text-ink-gray-1 rounded-4 flex items-center gap-1.5 py-1.5 pl-2.5 pr-3 text-sm font-medium shadow-lg'

  const icon = document.createElement('span')
  icon.className = 'flex'
  render(h(FolderInput, { size: 16 }), icon)
  icon.firstElementChild?.setAttribute('class', 'lucide')

  const label = document.createElement('span')
  label.textContent =
    count === 1 ? __('Moving 1 conversation') : __('Moving {0} conversations', [String(count)])

  chip.append(icon, label)
  chip.style.cssText += ';position:fixed;top:-1000px;left:-1000px;white-space:nowrap;'
  document.body.appendChild(chip)

  e.dataTransfer.setDragImage(chip, 12, 12)
  setTimeout(() => {
    render(null, icon)
    chip.remove()
  })
}

type MoveHandler = (byMailbox: Record<string, string[]>) => void

let move: MoveHandler | null = null

export const useThreadDrag = () => ({
  threadIds,
  filedIn,
  overMailbox,

  isDragging: computed(() => threadIds.value.length > 0),

  setMoveHandler: (handler: MoveHandler | null) => {
    move = handler
  },

  start: (ids: string[], mailboxIds: string[], e?: DragEvent) => {
    threadIds.value = ids
    filedIn.value = mailboxIds
    if (e) setDragChip(e, ids.length)
  },

  end: () => {
    threadIds.value = []
    filedIn.value = []
    overMailbox.value = ''
  },

  drop: (mailboxId: string) => {
    const ids = threadIds.value
    threadIds.value = []
    filedIn.value = []
    overMailbox.value = ''
    if (ids.length && move) move({ [mailboxId]: ids })
  },
})
