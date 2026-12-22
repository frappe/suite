import { api, client } from '@/api'
import { translate as __ } from '@/platform/translation'

import { withProgress } from './feedback'

const REVOKE_MS = 60_000

export async function downloadUnmoved(
  node: string,
  title: string,
  ask: (node: string) => Promise<Blob> = (n) =>
    client.query(api.sheets.spreadsheets.downloadXlsx, { node: n }),
): Promise<boolean> {
  const name = `${title.replace(/\.xlsx$/i, '') || __('Spreadsheet')}.xlsx`
  const saved = await withProgress(
    __('Preparing {0}…', [name]),
    async () => {
      const blob = await ask(node)
      const href = URL.createObjectURL(blob)
      Object.assign(document.createElement('a'), { href, download: name }).click()
      setTimeout(() => URL.revokeObjectURL(href), REVOKE_MS)
      return true
    },
    { failed: __("Couldn't download {0}", [name]) },
  )
  return saved === true
}
