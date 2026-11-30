type PlainTextBlockKind = 'body' | 'quote' | 'signature'

interface PlainTextBlock {
  kind: PlainTextBlockKind
  depth: number
  text: string
}

const QUOTE_PREFIX = /^((?:>[ \t]?)+)/

const quoteDepth = (line: string) => line.match(QUOTE_PREFIX)?.[1].match(/>/g)?.length ?? 0

const stripQuotePrefix = (line: string) => line.replace(QUOTE_PREFIX, '')

const isSeparator = (line: string) => line === '-- ' || line === '--'

export const splitPlainText = (text: string): PlainTextBlock[] => {
  if (!text) return []

  const lines = text.replace(/\r\n?/g, '\n').split('\n')

  let signatureAt = -1
  lines.forEach((line, index) => {
    if (quoteDepth(line) === 0 && isSeparator(line)) signatureAt = index
  })

  const blocks: PlainTextBlock[] = []
  lines.forEach((line, index) => {
    const inSignature = signatureAt !== -1 && index >= signatureAt
    const depth = inSignature ? 0 : quoteDepth(line)
    const kind: PlainTextBlockKind = inSignature ? 'signature' : depth ? 'quote' : 'body'
    const content = inSignature ? line : stripQuotePrefix(line)
    const last = blocks.at(-1)
    if (last && last.kind === kind && last.depth === depth) last.text += '\n' + content
    else blocks.push({ kind, depth, text: content })
  })

  return blocks.filter((block) => block.kind !== 'body' || block.text.trim())
}

export const withoutQuoteLead = (text: string): string => {
  const lines = text.trimEnd().split('\n')
  return lines.at(-1)?.trimEnd().endsWith(':') ? lines.slice(0, -1).join('\n') : text
}

interface PlainTextSegment {
  kind: PlainTextBlockKind
  blocks: PlainTextBlock[]
}

export const groupPlainText = (text: string): PlainTextSegment[] =>
  splitPlainText(text).reduce<PlainTextSegment[]>((segments, block) => {
    const last = segments.at(-1)
    if (block.kind === 'quote' && last?.kind === 'quote') last.blocks.push(block)
    else segments.push({ kind: block.kind, blocks: [block] })
    return segments
  }, [])
