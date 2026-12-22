import { createChartEngine } from '../../engine/charts'
import { createCommentsEngine } from '../../engine/comments'
import { createCondFormatEngine } from '../../engine/cond-format'
import { createFormatsEngine } from '../../engine/formats'
import { createMergeEngine } from '../../engine/merge'
import { createNamedRanges } from '../../engine/named-ranges'
import { createPivotEngine } from '../../engine/pivot'
import { createProtectionEngine } from '../../engine/protection'
import { createSlicerEngine } from '../../engine/slicers'
import { createValidationEngine } from '../../engine/validation'

export function makeStores() {
  let view: Record<string, unknown> = {}
  return {
    formats: createFormatsEngine(),
    comments: createCommentsEngine(),
    validation: createValidationEngine(),
    merge: createMergeEngine(),
    protection: createProtectionEngine(),
    view: {
      snapshot: () => structuredClone(view),
      restore: (v: Record<string, unknown>) => (view = v),
    },
    condFormat: createCondFormatEngine(),
    slicers: createSlicerEngine(),
    charts: createChartEngine(),
    pivot: createPivotEngine(),
    namedRanges: createNamedRanges(),
  }
}
