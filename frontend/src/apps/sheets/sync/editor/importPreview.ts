import type { CollabSession } from '@/platform/collab'

import { cellId } from '../../utils/cells'
import { syncRequester } from '../session/page'
import { isRecord } from './values'

type Page = Pick<CollabSession, 'nodeId' | 'credentials'>

export interface PreviewTab {
  name: string
  cells: Record<string, string>
}

const HTTP_OK = 200
const ROW = /^\d{1,7}$/

function tabIn(value: unknown): PreviewTab | null {
  if (!isRecord(value) || typeof value.name !== 'string' || !value.name) return null
  if (!isRecord(value.rows)) return null
  const cells: Record<string, string> = {}
  for (const [row, texts] of Object.entries(value.rows)) {
    if (!ROW.test(row) || !Array.isArray(texts)) continue
    texts.forEach((text: unknown, col) => {
      if (typeof text === 'string' && text) cells[cellId(Number(row), col)] = text
    })
  }
  return { name: value.name, cells }
}

export function previewIn(answer: unknown): PreviewTab[] {
  const preview = isRecord(answer) ? answer.preview : null
  if (!isRecord(preview) || !Array.isArray(preview.tabs)) return []
  return preview.tabs.map(tabIn).filter((tab): tab is PreviewTab => tab !== null)
}

export async function readImportPreview(page: Page): Promise<PreviewTab[]> {
  try {
    const { status, bytes } = await syncRequester(page)({ address: 'preview' })
    return status === HTTP_OK ? previewIn(JSON.parse(new TextDecoder().decode(bytes))) : []
  } catch {
    return []
  }
}
