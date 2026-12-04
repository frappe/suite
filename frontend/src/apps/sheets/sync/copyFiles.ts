import type { SavedCopy } from './copy'

export interface CopyFile {
  files?: number
  head?: SavedCopy['head']
  chunks: SavedCopy['chunks']
}

export function fromFiles(files: readonly CopyFile[]): SavedCopy {
  const head = files[0]?.head
  if (!head) throw new Error('A saved copy needs its first file')
  return { head, chunks: Object.assign({}, ...files.map((file) => file.chunks)) }
}
