import { reactive } from 'vue'

import { isAutoLinkText } from '../../engine/links.js'
import { fetchLinkPreview } from '../../services/linkPreview.js'

export function useLinkCard({
  formats,
  currentSheet,
  activeCell,
  formulaValue,
  readOnly,
  gridWrapRef,
  getGrid,
  inputAt,
  readInput,
  writeInputs,
  cellBlocked,
  cellSilentlyProtected,
  recordFormatOp,
  pushEditOp,
  refreshActiveFormat,
  syncFlags,
  markDirty,
  openHyperlinkDialog,
  freezeRows,
  freezeCols,
}) {
  const linkCard = reactive({
    open: false,
    id: /** @type {string | null} */ (null),
    r: 0,
    c: 0,
    url: '',
    anchor: /** @type {{ x: number, y: number } | null} */ (null),
    preview: {},
    offerReplace: false,
  })
  let _linkShowTimer = null
  let _linkHideTimer = null
  let _openedAt = null

  function onLinkHover(info) {
    if (info) {
      clearTimeout(_linkHideTimer)
      if (linkCard.open && linkCard.id === info.id && linkCard.url === info.url) return
      clearTimeout(_linkShowTimer)
      _linkShowTimer = setTimeout(() => _openLinkCard(info), 300)
    } else {
      clearTimeout(_linkShowTimer)
      _scheduleLinkCardHide()
    }
  }
  function _scheduleLinkCardHide() {
    clearTimeout(_linkHideTimer)
    _linkHideTimer = setTimeout(() => {
      linkCard.open = false
    }, 250)
  }
  function onLinkCardEnter() {
    clearTimeout(_linkHideTimer)
  }
  function onLinkCardLeave() {
    _scheduleLinkCardHide()
  }
  function _openLinkCard(info) {
    const rect = getGrid()?.getCellRect?.(info.r, info.c)
    if (!rect) return
    const CARD_W = 340,
      EST_H = 120
    const wrapW = gridWrapRef.value?.offsetWidth ?? Infinity
    const wrapH = gridWrapRef.value?.offsetHeight ?? Infinity
    const x = Math.max(0, Math.min(rect.x, wrapW - CARD_W - 8))
    const y =
      rect.y + rect.height + EST_H > wrapH ? Math.max(0, rect.y - EST_H) : rect.y + rect.height + 2
    _openedAt = _placement(info.r, info.c)
    const isHttp = /^https?:\/\//i.test(info.url)
    Object.assign(linkCard, {
      open: true,
      id: info.id,
      r: info.r,
      c: info.c,
      url: info.url,
      anchor: {
        x,
        y,
      },
      preview: isHttp
        ? {
            loading: true,
          }
        : {},
      offerReplace: false,
    })
    if (!isHttp) return
    fetchLinkPreview(info.url).then((res) => {
      if (!linkCard.open || linkCard.url !== info.url) return
      linkCard.preview = {
        ...res,
        loading: false,
      }
      linkCard.offerReplace =
        !readOnly.value &&
        !!res.title &&
        isAutoLinkText(inputAt(linkCard.id) ?? '', linkCard.url) &&
        !cellSilentlyProtected(linkCard.id)
    })
  }
  function _placement(r, c) {
    const grid = getGrid()
    const cell = grid?.getCellRect?.(r, c)
    const pane = grid?.getCellRect?.(freezeRows?.value ?? 0, freezeCols?.value ?? 0)
    return cell && pane ? [cell.x, cell.y, pane.x, pane.y].join() : null
  }
  function onGridRender() {
    if (!linkCard.open || !_openedAt) return
    if (_placement(linkCard.r, linkCard.c) !== _openedAt) linkCard.open = false
  }
  function openLinkCardUrl() {
    window.open(linkCard.url, '_blank', 'noopener,noreferrer')
  }
  function editLinkCardCell() {
    linkCard.open = false
    getGrid()?.moveTo?.(linkCard.r, linkCard.c)
    openHyperlinkDialog()
  }
  function unlinkLinkCardCell() {
    const sn = currentSheet.value
    const id = linkCard.id
    linkCard.open = false
    if (!id || readOnly.value || cellBlocked(id, sn)) return
    recordFormatOp([id], sn, () =>
      formats.applyToRange(
        [id],
        {
          hyperlink: null,
        },
        sn,
      ),
    )
    refreshActiveFormat()
    getGrid()?.render()
    syncFlags()
    markDirty()
  }
  async function replaceLinkWithTitle() {
    const sn = currentSheet.value
    const id = linkCard.id
    const title = linkCard.preview?.title
    linkCard.open = false
    if (!id || !title || readOnly.value || cellBlocked(id, sn)) return
    const before = { [id]: await readInput(id, sn) }
    const after = { [id]: title }
    writeInputs(sn, after)
    pushEditOp(sn, before, after, 'Replace URL with title')
    if (activeCell.value === id) formulaValue.value = title
  }

  return {
    linkCard,
    onLinkHover,
    onLinkCardEnter,
    onLinkCardLeave,
    onGridRender,
    openLinkCardUrl,
    editLinkCardCell,
    unlinkLinkCardCell,
    replaceLinkWithTitle,
  }
}
