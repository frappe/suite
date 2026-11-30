const kept = new Map<string, HTMLImageElement>()
let keeps = 0

export function previewImage(url: string): HTMLImageElement {
  const known = kept.get(url)
  if (known) return known
  const image = document.createElement('img')
  image.decoding = 'async'
  image.addEventListener('error', () => kept.get(url) === image && kept.delete(url), { once: true })
  image.src = url
  kept.set(url, image)
  return image
}

export function keepImages(shown: string | null, beside: readonly string[]): void {
  const keep = ++keeps
  const urls = shown ? [shown, ...beside] : beside
  for (const url of kept.keys()) if (!urls.includes(url)) kept.delete(url)
  const loadBeside = () => keep === keeps && beside.forEach(previewImage)
  const image = shown ? previewImage(shown) : null
  if (!image || image.complete) return void loadBeside()
  image.addEventListener('load', loadBeside, { once: true })
  image.addEventListener('error', loadBeside, { once: true })
}

export function releaseImages(): void {
  const keep = keeps
  queueMicrotask(() => {
    if (keep !== keeps) return
    keeps++
    kept.clear()
  })
}
