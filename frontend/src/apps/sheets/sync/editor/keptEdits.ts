import { toast } from 'frappe-ui'

import { translate as __ } from '@/platform/translation'

import { cellId } from '../../utils/cells'
import type { KeptEdits } from '../session/types'

const quoted = (text: string) => `"${text.replace(/"/g, '""')}"`

export function keptCsv(edits: readonly KeptEdits[]): string {
  const cells = edits
    .flatMap((kept) => kept.cells)
    .map(({ tab, row, col, text }) => [tab, cellId(row, col), text])
  const objects = edits
    .flatMap((kept) => kept.objects)
    .map(([, type, value]) => ['', type, JSON.stringify(value)])
  return [[__('Sheet'), __('Cell'), __('Text')], ...cells, ...objects]
    .map((row) => row.map(quoted).join(','))
    .join('\n')
}

export function offerKept(edits: readonly KeptEdits[], discard: (ids: string[]) => void): void {
  toast.warning(__("Some of your changes couldn't be added. They are kept on this device."), {
    duration: Number.POSITIVE_INFINITY,
    action: {
      label: __('Download'),
      onClick() {
        const blob = new Blob([keptCsv(edits)], { type: 'text/csv' })
        const href = URL.createObjectURL(blob)
        Object.assign(document.createElement('a'), { href, download: 'changes.csv' }).click()
        discard(edits.map(({ id }) => id))
      },
    },
  })
}
