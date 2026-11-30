export const getAttachmentOptions = () => [
  { label: __('All'), value: ' ' },
  { label: __('With Attachments'), value: 'true' },
  { label: __('Without Attachments'), value: 'false' },
]

export const getReadStatusOptions = () => [
  { label: __('All'), value: ' ' },
  { label: __('Read'), value: 'true' },
  { label: __('Unread'), value: 'false' },
]

export const FOLDER_ICON_MAP = {
  inbox: 'inbox',
  sent: 'send',
  trash: 'trash-2',
  junk: 'mail-warning',
  drafts: 'pencil-line',
  archive: 'archive',
  important: 'bookmark',
  snoozed: 'clock',
}

export const FOLDER_ICON_CLASS_MAP = {
  inbox: 'lucide-inbox',
  send: 'lucide-send',
  'trash-2': 'lucide-trash-2',
  'mail-warning': 'lucide-mail-warning',
  'pencil-line': 'lucide-pencil-line',
  archive: 'lucide-archive',
  bookmark: 'lucide-bookmark',
  clock: 'lucide-clock',
  star: 'lucide-star',
  folder: 'lucide-folder',
}

export const FOLDER_ICON_COLOR_MAP = {
  Gray: '',
  Blue: '!text-blue-500',
  Green: '!text-green-500',
  Amber: '!text-amber-500',
  Red: '!text-red-500',
  Purple: '!text-purple-500',
}

export const FOLDER_COLOR_MAP = {
  Gray: 'bg-surface-gray-8',
  Blue: 'bg-blue-500',
  Green: 'bg-green-500',
  Amber: 'bg-amber-500',
  Red: 'bg-red-500',
  Purple: 'bg-purple-500',
}

export const FLAGGED_STAR_STYLE =
  'fill: var(--ink-amber-6); color: var(--ink-amber-6); ' +
  'mask-image: none; -webkit-mask-image: none; background-color: transparent'

export const PINNED_PIN_STYLE =
  'fill: var(--ink-blue-6); color: var(--ink-blue-6); ' +
  'mask-image: none; -webkit-mask-image: none; background-color: transparent'

export const SPLIT_LIST_CLASS = 'w-[28vw] min-w-64 shrink-0 border-r lg:min-w-80'

export const SPLIT_PANE_CLASS = 'min-w-56 flex-1 lg:min-w-64'

export const ROW_BOX_CLASS = 'flex space-x-2.5 border-b px-3.5 py-2.5 sm:space-x-5 sm:px-5 sm:py-2'

export const GROUP_HEADER_BOX_CLASS =
  'flex h-9 items-center border-b bg-surface-gray-1 px-3.5 sm:px-5'

const BAR =
  "relative sm:before:absolute sm:before:inset-y-0 sm:before:left-0 sm:before:rounded-r-full sm:before:bg-[var(--ink-gray-8)] sm:before:content-['']"
export const CURSOR_BAR_CLASS = `${BAR} sm:before:w-[1.5px]`
export const OPEN_BAR_CLASS = `${BAR} sm:before:w-[3px]`
