import { api, client } from '@/api'
import { translate as __ } from '@/platform/translation'

import { withProgress } from './feedback'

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
      Object.assign(document.createElement('a'), {
        href: URL.createObjectURL(blob),
        download: name,
      }).click()
      return true
    },
    { failed: __("Couldn't download {0}", [name]) },
  )
  return saved === true
}
