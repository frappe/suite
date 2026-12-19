import type { Rect } from '../engine/types'
import { isWholeCols, isWholeRows, known, type Fields } from './agentFields'
import type { Area } from './agentRead'
import { refuseField } from './agentRefusal'
import type { Builder, Group, StepsBuild } from './agentSteps'
import type { GlueStores } from './editor/glueStores'
import { writeObjects } from './editor/storeObjects'
import { fromRuns } from './ids'
import type { Tab } from './lists'
import { fromIds } from './refs'
import type { HeldObject, ObjectType } from './steps'

export const shownStore = <Snapshot>(snapshot: Snapshot) => ({
  snapshot: () => snapshot,
  restore: () => {},
})

export function heldObject(build: StepsBuild, step: Fields, type: ObjectType, group: Group) {
  const { id } = step
  if (typeof id !== 'string' && typeof id !== 'number') refuseField('id')
  const key = String(id)
  for (const tab of build.workbook.lists.live()) {
    const held = build.workbook.objects(tab.id).find(([one, kind]) => one === key && kind === type)
    if (!held) continue
    group.tabs.set(tab.id, tab.name)
    return { tab, id: key, value: held[2] }
  }
  return refuseField('id')
}

export function storedShape(build: StepsBuild, tab: Tab, stores: GlueStores) {
  const { workbook } = build
  const objects = workbook.objects(tab.id).map(([id, type, value]): HeldObject => {
    const { formula } = value
    if (formula === undefined) return [id, type, value]
    return [id, type, { ...value, formula: fromIds(formula, tab.id, workbook.lists) }]
  })
  writeObjects(stores, workbook.lists, [{ tab, objects, rows: [], cols: [] }])
}

export function objectRect(build: StepsBuild, { tab, box }: Area, group: Group): Rect {
  const rows = fromRuns(build.lineRuns(tab, 'row', box[0], box[2], group)).length
  const cols = fromRuns(build.lineRuns(tab, 'col', box[1], box[3], group)).length
  build.takeTyped()
  return { r0: box[0], c0: box[1], r1: box[0] + rows - 1, c1: box[1] + cols - 1 }
}

export function cellArea(build: StepsBuild, step: Fields, field: string, group: Group): Area {
  const area = build.area(step, group, field)
  if (area.isWhole || isWholeRows(area.box) || isWholeCols(area.box)) refuseField(field)
  return area
}

export function removeObject(type: ObjectType): Builder {
  return (build, step, group) => {
    known(step, ['op', 'id'])
    const { tab, id } = heldObject(build, step, type, group)
    return [{ op: 'put', sheet: tab.id, type, id, value: null }]
  }
}
