import { ref } from 'vue'

const KEY = 'sheets:recent-colours'
const MAX = 9
const HEX = /^#[0-9a-f]{6}$/

function load(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    if (!Array.isArray(saved)) return []
    return saved.filter((c): c is string => typeof c === 'string' && HEX.test(c)).slice(0, MAX)
  } catch {
    return []
  }
}

export const recentColours = ref<string[]>(load())

export function refreshRecentColours(): void {
  recentColours.value = load()
}

export function rememberColour(colour: string): void {
  const hex = typeof colour === 'string' ? colour.toLowerCase() : ''
  if (!HEX.test(hex)) return
  recentColours.value = [hex, ...load().filter((c) => c !== hex)].slice(0, MAX)
  try {
    localStorage.setItem(KEY, JSON.stringify(recentColours.value))
  } catch {
    return
  }
}
