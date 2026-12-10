export const FONT_FAMILY_STACK = {
  inter: 'InterVar, Inter, ui-sans-serif, system-ui, sans-serif',
  serif: 'ui-serif, Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  system: 'system-ui, -apple-system, BlinkMacSystemFont, sans-serif',
} satisfies Record<string, string>

const BUILT_IN_STACKS = new Set<string>(Object.values(FONT_FAMILY_STACK))

export function ownFontName(stack: unknown): string | null {
  if (typeof stack !== 'string' || !stack || BUILT_IN_STACKS.has(stack)) return null
  return (
    stack
      .split(',')[0]!
      .trim()
      .replace(/^["']|["']$/g, '') || null
  )
}
