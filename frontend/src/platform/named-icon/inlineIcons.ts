import Archive from '~icons/lucide/archive'
import AtSign from '~icons/lucide/at-sign'
import Ban from '~icons/lucide/ban'
import Bookmark from '~icons/lucide/bookmark'
import ChevronRight from '~icons/lucide/chevron-right'
import Clock from '~icons/lucide/clock'
import Folder from '~icons/lucide/folder'
import Inbox from '~icons/lucide/inbox'
import Mail from '~icons/lucide/mail'
import MailOpen from '~icons/lucide/mail-open'
import MailWarning from '~icons/lucide/mail-warning'
import Paperclip from '~icons/lucide/paperclip'
import PencilLine from '~icons/lucide/pencil-line'
import Plus from '~icons/lucide/plus'
import Search from '~icons/lucide/search'
import Send from '~icons/lucide/send'
import Star from '~icons/lucide/star'
import Trash2 from '~icons/lucide/trash-2'
import X from '~icons/lucide/x'
import type { Component } from 'vue'

export const INLINE_ICONS: ReadonlyMap<string, Component> = new Map<string, Component>([
  ['archive', Archive],
  ['at-sign', AtSign],
  ['ban', Ban],
  ['bookmark', Bookmark],
  ['chevron-right', ChevronRight],
  ['clock', Clock],
  ['folder', Folder],
  ['inbox', Inbox],
  ['mail', Mail],
  ['mail-open', MailOpen],
  ['mail-warning', MailWarning],
  ['paperclip', Paperclip],
  ['pencil-line', PencilLine],
  ['plus', Plus],
  ['search', Search],
  ['send', Send],
  ['star', Star],
  ['trash-2', Trash2],
  ['x', X],
])
