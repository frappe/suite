import { dialog } from 'frappe-ui'

import { translate as __ } from '@/platform/translation'

export function confirmLeave({
  title = __('Leave this page?'),
  message = __('Your unsaved changes may be lost.'),
  confirmLabel = __('Leave'),
  focusConfirm = false,
} = {}) {
  return new Promise<boolean>((resolve) => {
    let settled = false
    const finish = (value: boolean) => {
      if (settled) return
      settled = true
      resolve(value)
    }

    const actions = focusConfirm
      ? [
          {
            label: __('Stay'),
            variant: 'outline' as const,
            onClick: () => finish(false),
          },
          {
            label: confirmLabel,
            variant: 'solid' as const,
            theme: 'red' as const,
            autofocus: true,
            onClick: () => finish(true),
          },
        ]
      : undefined

    dialog.confirm({
      title,
      message,
      confirmLabel,
      cancelLabel: __('Stay'),
      theme: 'red',
      onConfirm: () => finish(true),
      onCancel: () => finish(false),
      actions,
    })
  })
}
