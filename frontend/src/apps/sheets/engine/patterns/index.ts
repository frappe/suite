import type { DateOrder } from '../../core/date-order.js'
import { alphabeticDetector } from './alphabetic.js'
import { dateDetector } from './date.js'
import { namedSequenceDetector } from './named-sequence.js'
import { numericDetector } from './numeric.js'
import { textNumberDetector } from './text-number.js'
import { timeDetector } from './time.js'
import type { Detector, Series } from './types.js'

export type { Detector, Series } from './types.js'

const DETECTORS: readonly Detector[] = [
  dateDetector,
  timeDetector,
  namedSequenceDetector,
  textNumberDetector,
  alphabeticDetector,
  numericDetector,
]

export function detectSeries(values: readonly string[], order: DateOrder = 'mdy'): Series | null {
  if (values.length === 0) return null
  for (const det of DETECTORS) {
    const result = det.detect(values, order)
    if (result) return result
  }
  return null
}
