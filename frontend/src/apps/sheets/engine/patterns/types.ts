import type { DateOrder } from '../../core/date-order.js'

export interface Series {
  kind: 'numeric' | 'date' | 'time' | 'named-sequence' | 'text-number' | 'alphabetic'
  confidence: number
  _meta?: unknown
  next(offset: number, dir?: number): string | number
}

export interface Detector {
  detect(values: readonly string[], order?: DateOrder): Series | null
}
