import { toast } from 'frappe-ui'
import { ref } from 'vue'

import { isHandledLoadFailure } from '@/platform/load-failure/handled'
import { translate as __ } from '@/platform/translation'

const PAGE_BUILD = Number(__SUITE_BUILD__)

const minBuilds = ref<Record<string, string>>({})

export function belowMinBuild(product: string) {
  return PAGE_BUILD < Number(minBuilds.value[product] ?? 0)
}

let namedProducts: ReadonlySet<string> | null = null

function productLabel(product: string) {
  const labelMap = new Map<string, string>(
    Object.entries({
      calendar: __('Calendar'),
      drive: __('Drive'),
      mail: __('Mail'),
      meet: __('Meet'),
      sheets: __('Sheets'),
      slides: __('Slides'),
      writer: __('Writer'),
    }),
  )
  return labelMap.get(product) ?? product[0].toUpperCase() + product.slice(1)
}

function showBanner(pausedProducts: string[] = []) {
  const hasNewProduct = pausedProducts.some((product) => !namedProducts?.has(product))
  if (namedProducts && !hasNewProduct) return

  namedProducts = new Set(pausedProducts)
  const productLabels = pausedProducts.map(productLabel)
  let description: string | undefined
  if (productLabels.length) {
    description = __('Reload to keep editing in {0}', [productLabels.join(', ')])
  }

  const reloadAction = {
    label: __('Reload'),
    onClick: () => window.location.reload(),
  }
  const options = {
    id: 'suite-newer-build',
    duration: Infinity,
    description,
    action: reloadAction,
  }
  toast.info(__('A newer version is available'), options)
}

function parseMinBuilds(header: string): Record<string, string> | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(header)
  } catch {
    return null
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null
  }

  const builds: Record<string, string> = {}
  for (const [product, build] of Object.entries(parsed)) {
    if (typeof build === 'string' || typeof build === 'number') {
      builds[product] = String(build)
    }
  }

  return builds
}

function toUrl(input: RequestInfo | URL) {
  if (input instanceof Request) {
    return new URL(input.url)
  }

  return new URL(input, window.location.href)
}

function isSameOrigin(input: RequestInfo | URL) {
  const url = toUrl(input)
  return url.origin === window.location.origin
}

function readHeaders(headers: Headers) {
  const minBuildsHeader = headers.get('X-Suite-Min-Builds')
  const parsedMinBuilds = minBuildsHeader && parseMinBuilds(minBuildsHeader)
  if (parsedMinBuilds) {
    minBuilds.value = parsedMinBuilds
  }

  const pausedProducts = Object.keys(minBuilds.value).filter(belowMinBuild)
  if (pausedProducts.length) {
    showBanner(pausedProducts)
  } else if (Number(headers.get('X-Suite-Build')) > PAGE_BUILD) {
    showBanner()
  }
}

function onPreloadError(event: Event) {
  const error = 'payload' in event ? event.payload : null
  setTimeout(() => {
    if (!isHandledLoadFailure(error)) showBanner()
  })
}

export function watchBuild() {
  if (import.meta.env.DEV) return

  const originalFetch = window.fetch
  async function fetchReadingBuild(...args: Parameters<typeof fetch>) {
    const response = await originalFetch(...args)
    if (isSameOrigin(args[0])) {
      readHeaders(response.headers)
    }

    return response
  }

  window.fetch = fetchReadingBuild

  window.addEventListener('vite:preloadError', onPreloadError)
}
