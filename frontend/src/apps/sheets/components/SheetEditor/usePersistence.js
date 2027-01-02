import { ref } from 'vue'

import { api, client } from '@/api'

import { base64ToBytes, bytesToBase64, ENGINE_VERSION } from '../../core/snapshot-codec'
import { decodeFromDownload, isDecompressionSupported } from '../../utils/compress.js'
import { applyLegacyPlan, planLegacySheet } from '../../utils/legacy-sheet'
import { isRefusal } from '../../utils/relay.js'

export function usePersistence({
  engine,
  formats,
  merge,
  comments,
  validation,
  protection,
  condFormat,
  sortFilter,
  slicers,
  pivot,
  charts,
  namedRanges,
  getViewState,
  applyViewState,
  currentTitle,
  requestContext,
  isDayFirst,
}) {
  /** @type {import('vue').Ref<{ kind: string, message: string } | null>} */
  const loadError = ref(null)
  /** @type {import('vue').Ref<string | null>} */
  const legacyCurrent = ref(null)
  /** @type {import('vue').Ref<string | null>} */
  const importedFrom = ref(null)
  const sideStores = [
    merge,
    comments,
    validation,
    protection,
    condFormat,
    sortFilter,
    slicers,
    pivot,
    charts,
    namedRanges,
  ]
  async function loadSheet(name) {
    loadError.value = null
    try {
      const canGz = isDecompressionSupported()
      const doc = await client.query(
        api.sheets.documents.get,
        {
          name,
          compressed: canGz ? 1 : 0,
        },
        {
          context: requestContext,
        },
      )
      const plain = canGz ? await decodeFromDownload(doc.sheets_data) : doc.sheets_data
      await loadBody(JSON.parse(plain || '{}'), { inDrive: Boolean(doc.node) })
      currentTitle.value = doc.title
      return doc
    } catch (err) {
      console.error('Load failed:', err)
      const t = err?.type || ''
      const kind =
        t === 'DoesNotExistError' || t === 'DriveNotFound'
          ? 'missing'
          : isRefusal(err)
            ? 'denied'
            : 'other'
      loadError.value = {
        kind,
        message: err?.message || 'Could not open this sheet',
      }
      return null
    }
  }

  async function loadBody(saved, { inDrive }) {
    if (saved.formats) formats.restore(saved.formats)
    await _startEngine(saved)
    const plan = saved.engine ? null : planLegacySheet(saved.sheet)
    const converted = plan ? await applyLegacyPlan(engine.client(), plan) : null
    if (converted && !converted.ok)
      console.error('[sheets] could not convert a develop sheet:', converted.error)
    const renamed = converted?.ok ? Object.entries(plan.renamed) : []
    if (renamed.length && saved.view) saved.view = _renameKeys(saved.view, plan.renamed)
    if (saved.merge && merge?.restore) merge.restore(saved.merge)
    const commentsInDrive = plan && inDrive
    if (saved.comments && comments?.restore && !commentsInDrive) comments.restore(saved.comments)
    if (saved.validation && validation?.restore) validation.restore(saved.validation)
    if (saved.protection && protection?.restore) protection.restore(saved.protection)
    if (saved.condFormat && condFormat?.restore) condFormat.restore(saved.condFormat)
    if (saved.sortFilter && sortFilter?.restore) sortFilter.restore(saved.sortFilter)
    if (saved.slicers && slicers?.restore) slicers.restore(saved.slicers)
    if (saved.view && applyViewState) applyViewState(saved.view)
    if (saved.pivot && pivot?.restore) pivot.restore(saved.pivot)
    if (saved.charts && charts?.restore) charts.restore(saved.charts)
    if (saved.namedRanges && namedRanges?.restore) namedRanges.restore(saved.namedRanges)
    for (const [from, to] of renamed) {
      for (const store of [formats, ...sideStores]) store?.renameSheet?.(from, to)
    }
    if (saved.namedRanges && namedRanges?.restore) {
      const sheets = engine.client?.()?.sheets
      if (sheets && namedRanges.deleteSheet && converted?.ok !== false) {
        const have = new Set(sheets.map((s) => s.toLowerCase()))
        for (const e of namedRanges.list())
          if (e.sheet && !have.has(e.sheet.toLowerCase())) namedRanges.deleteSheet(e.sheet)
      }
      engine.syncDefinedNames?.()
    } else if (converted?.ok) {
      engine.syncDefinedNames?.()
    }
    legacyCurrent.value = plan?.current ?? null
    importedFrom.value =
      typeof saved.imported_from === 'string' && saved.imported_from ? saved.imported_from : null
  }

  async function _startEngine(saved) {
    try {
      await engine.start(saved.engine ? base64ToBytes(saved.engine) : null)
    } catch (err) {
      const version = saved.engine_version
      if (!saved.engine || !version || version === ENGINE_VERSION) throw err
      throw new Error(
        `This sheet was saved by IronCalc ${version}, which this Sheets (IronCalc ${ENGINE_VERSION}) cannot read. Reload the page; if it still does not open, report it.`,
        { cause: err },
      )
    }
  }

  function _renameKeys(view, renamed) {
    if (typeof view !== 'object' || 'colW' in view || 'rowH' in view || 'freezeRows' in view)
      return view
    return Object.fromEntries(Object.entries(view).map(([k, v]) => [renamed[k] ?? k, v]))
  }

  /** @param {{ sheet: string, cell: string, value: string } | null} [draft] */
  async function workbookJson(draft = null) {
    const bytes = await engine.toBytes()
    const snapshot = {
      engine: bytesToBase64(bytes),
      engine_version: ENGINE_VERSION,
      formats: formats.snapshot(),
      merge: merge?.snapshot?.() ?? null,
      comments: comments?.snapshot?.() ?? null,
      validation: validation?.snapshot?.() ?? null,
      protection: protection?.snapshot?.() ?? null,
      condFormat: condFormat?.snapshot?.() ?? null,
      sortFilter: sortFilter?.snapshot?.() ?? null,
      slicers: slicers?.snapshot?.() ?? null,
      pivot: pivot?.snapshot?.() ?? null,
      charts: charts?.snapshot?.() ?? null,
      namedRanges: namedRanges?.snapshot?.() ?? null,
      view: getViewState?.() ?? null,
    }
    if (isDayFirst?.()) snapshot.day_first = true
    if (draft) snapshot.draft = draft
    return JSON.stringify(snapshot)
  }
  return {
    loadError,
    legacyCurrent,
    importedFrom,
    loadSheet,
    loadBody,
    workbookJson,
  }
}
