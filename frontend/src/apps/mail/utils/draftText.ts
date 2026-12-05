import { inertHtml } from '@/apps/mail/utils/html'

const linesOf = (html: string) => {
  const element = inertHtml(html)
  for (const br of element.querySelectorAll('br')) br.replaceWith('\n')
  for (const block of element.querySelectorAll('p, div, li, h1, h2, h3, blockquote'))
    block.append('\n')
  return (element.textContent ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

export const writtenText = (html = '', signature = '') => {
  const lines = linesOf(html)
  const signed = linesOf(signature)
  const ends = signed.length && signed.every((line, i) => lines.at(i - signed.length) === line)
  return (ends ? lines.slice(0, -signed.length) : lines).join('\n')
}
