import * as Y from 'yjs'

export async function liveVersion(doc: Y.Doc) {
  const stream = new Response(new Uint8Array(Y.encodeStateAsUpdate(doc))).body!.pipeThrough(
    new CompressionStream('gzip'),
  )
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer())
  return json({
    schema: 'draw-document/2',
    codec: 'yjs1',
    lineage: 'lineage-1',
    through_rev: 3,
    chain: '00',
    state: btoa(String.fromCharCode(...compressed)),
    html: null,
  })
}

export function json(record: unknown) {
  return new TextEncoder().encode(JSON.stringify(record))
}
