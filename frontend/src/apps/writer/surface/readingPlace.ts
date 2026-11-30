export interface ReadingPlace {
  block: number
  offset: number
}

function blocksIn(scroller: Element) {
  return [...(scroller.querySelector('.ProseMirror')?.children ?? [])]
}

export function readingPlace(scroller: Element): ReadingPlace | null {
  const top = scroller.getBoundingClientRect().top
  const blocks = blocksIn(scroller)
  const block = blocks.findIndex((element) => element.getBoundingClientRect().bottom > top)
  if (block < 0) {
    return null
  }

  return { block, offset: blocks[block].getBoundingClientRect().top - top }
}

export function goToPlace(scroller: Element | null, place: ReadingPlace | null) {
  if (!scroller || !place) {
    return
  }

  const blocks = blocksIn(scroller)
  const block = blocks[Math.min(place.block, blocks.length - 1)]
  if (!block) {
    return
  }

  const top = scroller.getBoundingClientRect().top
  scroller.scrollTop += block.getBoundingClientRect().top - top - place.offset
}
