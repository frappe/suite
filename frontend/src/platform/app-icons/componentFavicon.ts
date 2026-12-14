import { h, render, type Component } from 'vue'

import type { IconTheme } from './glyphs'

// The rail draws area icons in `currentColor`. A favicon has no surrounding
// text colour, so the tab gets the rail's ink for the OS colour scheme.
const INK: Record<IconTheme, string> = { light: '#383838', dark: '#e2e2e2' }

// Mirrors DuotoneIcon's scoped styles, which do not reach a detached SVG.
const TONES =
  "[data-tone='tint']{fill:currentColor;fill-opacity:.1}" +
  "[data-tone='accent']{fill:currentColor;fill-opacity:.5;stroke:none}"

const hrefs = new WeakMap<Component, Partial<Record<IconTheme, string | null>>>()

/** The favicon for an icon component that renders an inline `<svg>`, such as an area icon. */
export function componentFaviconHref(icon: Component, theme: IconTheme): string | null {
  let themed = hrefs.get(icon)
  if (!themed) hrefs.set(icon, (themed = {}))
  if (themed[theme] === undefined) themed[theme] = svgHref(icon, theme)
  return themed[theme]
}

function svgHref(icon: Component, theme: IconTheme): string | null {
  const host = document.createElement('div')
  render(h(icon), host)
  const svg = host.querySelector('svg')?.cloneNode(true)
  render(null, host)
  if (!(svg instanceof SVGSVGElement)) return null

  svg.setAttribute('color', INK[theme])
  const style = document.createElementNS(svg.namespaceURI, 'style')
  style.textContent = TONES
  svg.prepend(style)
  return `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`
}
