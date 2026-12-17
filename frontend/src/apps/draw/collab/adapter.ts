import type { CollabAdapter } from '@/platform/collab'

import declared from '../../../../../suite/draw/content/schema.json'
import { drawPosition } from './presence'

export const drawAdapter: CollabAdapter = {
  app: 'draw',
  schemaVersion: declared.schema,
  toPeerPosition: drawPosition,
  readersSharePosition: true,
}
