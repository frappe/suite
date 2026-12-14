import { h, render, type Component } from 'vue'

import type { IconTheme } from './glyphs'

export type FaviconInk = 'gray' | 'blue' | 'red'

// The rail draws area icons in `currentColor`. A favicon has no surrounding text colour, so the
// tab gets an ink for the OS colour scheme: Espresso 800 on light, 200 on dark, as the content-app
// icons draw their lines. Gray stays a near-black and near-white for contrast in the tab strip.
const INK: Record<FaviconInk, Record<IconTheme, string>> = {
  gray: { light: '#383838', dark: '#e2e2e2' },
  blue: { light: 'oklch(0.477 0.149 253.403)', dark: 'oklch(0.777 0.112 244.656)' },
  red: { light: 'oklch(0.438 0.153 26.273)', dark: 'oklch(0.727 0.169 22.177)' },
}

// Mirrors DuotoneIcon's scoped styles, which do not reach a detached SVG.
const TONES =
  "[data-tone='tint']{fill:currentColor;fill-opacity:.1}" +
  "[data-tone='accent']{fill:currentColor;fill-opacity:.5;stroke:none}"

const hrefs = new WeakMap<Component, Map<string, string | null>>()

/** The favicon for an icon component that renders an inline `<svg>`, such as an area icon. */
export function componentFaviconHref(
  icon: Component,
  theme: IconTheme,
  ink: FaviconInk = 'gray',
): string | null {
  let cached = hrefs.get(icon)
  if (!cached) hrefs.set(icon, (cached = new Map()))
  const key = `${ink}:${theme}`
  if (!cached.has(key)) cached.set(key, svgHref(icon, INK[ink][theme]))
  return cached.get(key) ?? null
}

function svgHref(icon: Component, color: string): string | null {
  const host = document.createElement('div')
  render(h(icon), host)
  const svg = host.querySelector('svg')?.cloneNode(true)
  render(null, host)
  if (!(svg instanceof SVGSVGElement)) return null

  svg.setAttribute('color', color)
  const style = document.createElementNS(svg.namespaceURI, 'style')
  style.textContent = TONES
  svg.prepend(style)
  return `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`
}
