import { casual, GB, type ParsedResult } from 'chrono-node/en'
import type { Dayjs } from 'dayjs'

import dayjs from '@/apps/mail/utils/dayjs'
import { findQuoteRoots } from '@/apps/mail/utils/quotedContent'

export interface MailMoment {
  date: string
  time?: string
}

export interface NamedDate {
  index: number
  length: number
  start: MailMoment
  end?: MailMoment
}

const RELATIVE_TAGS = ['casualReference/now', 'casualReference/yesterday', 'result/relativeDate']
const PAST = /^(?:last|past|previous)\b/i
const LEAD = /^(?:on|at)\s+/i
const TRAIL = /(?:[\s,;:!?]|(?<!\b[ap]\.m)\.)+$/i
const WEEKDAY = /\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/i
const SHORT_WEEKDAY = /\b(?:Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun)\b/
const SLASH_TAG = 'parser/SlashDateFormatParser'
const PART_TIMES = { morning: '09:00', afternoon: '14:00', evening: '18:00', tonight: '18:00' }
const THIS_PART = /^this\s+(?:afternoon|evening)$/i
const ATTRIBUTION = /(?:^|\n)[ \t]*On\s(?:[^\n]{0,200}\n){0,2}?[^\n]{0,200}?\bwrote\s*:/g
const HEADER_LINE = /^[ \t]*(?:From|Sent|Date|To|Cc|Subject):/i
const HEADER_NAMES = /^[ \t]*(?:From|To|Cc|Subject):/i

export interface MailReader {
  timeZone: string
  locale: string
}

const monthFirst = (locale: string) => {
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = new Intl.DateTimeFormat(locale).formatToParts(new Date(2026, 4, 6))
  } catch {
    parts = new Intl.DateTimeFormat().formatToParts(new Date(2026, 4, 6))
  }
  const order = parts.map((part) => part.type)
  return order.indexOf('month') < order.indexOf('day')
}

const inHeader = (lines: readonly string[]): boolean[] => {
  const result = lines.map(() => false)
  let start = 0
  for (let i = 0; i <= lines.length; i++) {
    if (i < lines.length && HEADER_LINE.test(lines[i])) continue
    const run = lines.slice(start, i)
    if (run.length > 1 && run.some((line) => HEADER_NAMES.test(line))) result.fill(true, start, i)
    start = i + 1
  }
  return result
}

const headerBlocks = (text: string): [number, number][] => {
  const lines = text.split('\n')
  const header = inHeader(lines)
  let offset = 0
  return lines.flatMap<[number, number]>((line, i) => {
    const from = offset
    offset += line.length + 1
    return header[i] ? [[from, from + line.length]] : []
  })
}

export function findMailDates(
  text: string,
  sentAt: string,
  { timeZone, locale }: MailReader,
): NamedDate[] {
  const sentUtc = dayjs.utc(sentAt)
  if (!text || !sentUtc.isValid()) return []
  const sent = sentUtc.tz(timeZone)
  const reference = { instant: sentUtc.toDate(), timezone: sent.utcOffset() }
  const sentDay = sent.format('YYYY-MM-DD')
  const chrono = monthFirst(locale) ? casual : GB
  const attributions = [
    ...[...text.matchAll(ATTRIBUTION)].map((match) => [match.index, match.index + match[0].length]),
    ...headerBlocks(text),
  ]
  const within = (result: ParsedResult) =>
    attributions.some(([from, to]) => result.index < to && result.index + result.text.length > from)
  return chrono.parse(withDaysAsDays(text), reference, { forwardDate: true }).flatMap((result) => {
    if (!namesADate(result) || within(result)) return []
    const date = toNamedDate(result, timeZone, sent)
    const { start } = result
    if (start.isCertain('month') && !start.isCertain('year')) {
      const dated = inItsYear(date, sent)
      return dated ? [dated] : []
    }
    return date.start.date >= sentDay ? [date] : []
  })
}

const DAY = String.raw`\d{1,2}(?:st|nd|rd|th)?`
const FROM_DAY = new RegExp(
  String.raw`\bfrom(?=\s+${DAY}(?:\s*(?:[-–]|to|until|till)\s*${DAY})?\s+(?:of\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b)`,
  'gi',
)
const withDaysAsDays = (text: string) => text.replace(FROM_DAY, (word) => ' '.repeat(word.length))

const RECENT_MONTHS = 2

const inItsYear = (date: NamedDate, sent: Dayjs): NamedDate | undefined => {
  const sentDay = sent.format('YYYY-MM-DD')
  const monthDay = date.start.date.slice(5)
  let year = sent.year()
  if (`${year}-${monthDay}` < sentDay) year++
  if (`${year - 1}-${monthDay}` >= sent.subtract(RECENT_MONTHS, 'month').format('YYYY-MM-DD'))
    return undefined
  const years = year - Number(date.start.date.slice(0, 4))
  const shift = (moment: MailMoment): MailMoment => ({
    ...moment,
    date: dayjs(moment.date).add(years, 'year').format('YYYY-MM-DD'),
  })
  return { ...date, start: shift(date.start), ...(date.end && { end: shift(date.end) }) }
}

const namesADate = (result: ParsedResult) => {
  const { start, text } = result
  const tags = result.tags()
  if (RELATIVE_TAGS.some((tag) => tags.has(tag)) || PAST.test(text)) return false
  if (partOfDay(result) && THIS_PART.test(text.replace(TRAIL, ''))) return true
  const time = start.isCertain('hour')
  const day = start.isCertain('day')
  if (!time && !day && !start.isCertain('weekday')) return false
  if (tags.has(SLASH_TAG) && !start.isCertain('year') && !time) return false
  if (day || !start.isCertain('weekday') || WEEKDAY.test(text)) return true
  const clock = start.isCertain('meridiem') || /\d:\d\d/.test(text)
  return time && clock && SHORT_WEEKDAY.test(text)
}

const partOfDay = (result: ParsedResult) => {
  if (result.start.isCertain('hour')) return undefined
  const tags = result.tags()
  return Object.entries(PART_TIMES).find(([part]) => tags.has(`casualReference/${part}`))?.[1]
}

const zeroLed = (text: string, hour: number) =>
  new RegExp(
    `\\b0${hour}[:.]\\d\\d|(?:\\bat|@|\\bfrom|\\buntil|\\btill|\\bto|[-–])\\s*0${hour}\\b`,
    'i',
  ).test(text)

const toNamedDate = (result: ParsedResult, timeZone: string, sent: Dayjs): NamedDate => {
  const lead = result.text.match(LEAD)?.[0].length ?? 0
  const sentDay = sent.format('YYYY-MM-DD')
  const workingHours = (hour: number) => !zeroLed(result.text, hour)
  const part = partOfDay(result)
  const from = moment(result.start, timeZone, {
    workingHours,
    part,
    dayFor: (time) =>
      time >= sent.format('HH:mm') || part ? sentDay : sent.add(1, 'day').format('YYYY-MM-DD'),
    weekday: /\bnext\b/i.test(result.text)
      ? 'as named'
      : { earliest: sent.format('YYYY-MM-DDTHH:mm') },
  })
  const until =
    result.end && moment(result.end, timeZone, { workingHours, dayFor: () => from.date })
  const trail = result.text.slice(lead).match(TRAIL)?.[0].length ?? 0
  return {
    index: result.index + lead,
    length: result.text.length - lead - trail,
    start: from,
    ...(until && endsAfter(from, until) && { end: until }),
  }
}

const pad = (value: number | null) => String(value ?? 0).padStart(2, '0')

interface MomentRules {
  workingHours: (hour: number) => boolean
  dayFor: (time: string) => string
  part?: string
  weekday?: 'as named' | { earliest: string }
}

const moment = (
  components: ParsedResult['start'],
  timeZone: string,
  { workingHours, dayFor, weekday, part }: MomentRules,
): MailMoment => {
  const named = `${pad(components.get('year'))}-${pad(components.get('month'))}-${pad(components.get('day'))}`
  if (!components.isCertain('hour') && !part) return { date: named }
  const time = part ?? clockTime(components, workingHours)
  let date = named
  if (!components.isCertain('day')) {
    if (!components.isCertain('weekday') || !weekday) date = dayFor(time)
    else if (weekday !== 'as named') {
      const sooner = dayjs(named).subtract(7, 'day').format('YYYY-MM-DD')
      if (`${sooner}T${time}` >= weekday.earliest) date = sooner
    }
  }
  if (!components.isCertain('timezoneOffset')) return { date, time }
  const at = dayjs
    .utc(`${date}T${time}`)
    .subtract(components.get('timezoneOffset') ?? 0, 'minute')
    .tz(timeZone)
  return { date: at.format('YYYY-MM-DD'), time: at.format('HH:mm') }
}

const clockTime = (
  components: ParsedResult['start'],
  workingHours: MomentRules['workingHours'],
) => {
  const written = components.get('hour') ?? 0
  const afternoon =
    !components.isCertain('meridiem') && written >= 1 && written <= 7 && workingHours(written)
  return `${pad(afternoon ? written + 12 : written)}:${pad(components.get('minute'))}`
}

const endsAfter = (start: MailMoment, end: MailMoment) => {
  if (!start.time) return !end.time && end.date > start.date
  return !!end.time && `${end.date}T${end.time}` > `${start.date}T${start.time}`
}

const SKIPPED =
  'a, button, code, pre, blockquote, kbd, samp, script, style, textarea, title, svg, ' +
  '[class~="gmail_attr"], [class~="x_gmail_attr"], [class~="moz-cite-prefix"], [class~="x_moz-cite-prefix"]'
const IN_LINE_SKIPPED = 'a, button, code, kbd, samp, svg'
const BLOCKS =
  'address, article, aside, body, center, dd, div, dl, dt, figure, footer, form, h1, h2, h3, h4, h5, h6, header, hr, li, main, nav, ol, p, section, table, tbody, td, tfoot, th, thead, tr, ul'
const INLINE = new Set([
  'B',
  'BIG',
  'EM',
  'FONT',
  'I',
  'MARK',
  'S',
  'SMALL',
  'SPAN',
  'STRONG',
  'SUB',
  'SUP',
  'U',
])
const SCAN_LIMIT = 50_000

const MAIL_DATE_ATTRIBUTE = 'data-mail-date'

export function markMailDates(
  doc: Document,
  sentAt: string,
  reader: MailReader,
  label: string,
): NamedDate[] {
  const body = doc.body
  if (!body) return []
  body
    .querySelectorAll(`[${MAIL_DATE_ATTRIBUTE}]`)
    .forEach((element) => element.removeAttribute(MAIL_DATE_ATTRIBUTE))
  const trail = new Set(findQuoteRoots(doc))
  const runs: { nodes: Text[]; line: number }[] = []
  let broken = false
  let newLine = true
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      if (node instanceof Element && (trail.has(node) || node.matches(SKIPPED))) {
        broken = true
        if (!node.matches(IN_LINE_SKIPPED)) newLine = true
        return NodeFilter.FILTER_REJECT
      }
      return NodeFilter.FILTER_ACCEPT
    },
  })
  let block: Element = body
  let line = -1
  let scanned = 0
  for (let node = walker.nextNode(); node && scanned < SCAN_LIMIT; node = walker.nextNode()) {
    if (!(node instanceof Text)) {
      if (!(node instanceof Element && INLINE.has(node.tagName))) broken = newLine = true
      continue
    }
    const at = node.parentElement?.closest(BLOCKS) ?? body
    if (newLine || at !== block) line++
    if (broken || at !== block || !runs.length) runs.push({ nodes: [], line })
    broken = newLine = false
    block = at
    runs.at(-1)!.nodes.push(node)
    scanned += node.data.length
  }

  const texts = runs.map((run) => run.nodes.map((node) => node.data).join(''))
  const lines: string[] = []
  runs.forEach((run, r) => (lines[run.line] = (lines[run.line] ?? '') + texts[r]))
  const header = inHeader(lines)
  const dates: NamedDate[] = []
  for (const [r, { nodes: run, line: on }] of runs.entries()) {
    if (header[on]) continue
    const text = texts[r]
    const found = findMailDates(text, sentAt, reader)
    if (!found.length) continue
    const opened = new Set<number>()
    let offset = 0
    for (const node of run) {
      const nodeStart = offset
      offset += node.data.length
      const cuts = found.flatMap((date, i) => {
        const from = Math.max(date.index, nodeStart)
        const to = Math.min(date.index + date.length, offset)
        if (from >= to) return []
        const first = !opened.has(i)
        opened.add(i)
        const name = first ? text.slice(date.index, date.index + date.length) : undefined
        return [{ from: from - nodeStart, to: to - nodeStart, id: dates.length + i, name }]
      })
      if (cuts.length) wrap(node, cuts, label)
    }
    dates.push(...found)
  }
  return dates
}

interface Cut {
  from: number
  to: number
  id: number
  name?: string
}

const wrap = (node: Text, cuts: Cut[], label: string) => {
  const doc = node.ownerDocument
  const fragment = doc.createDocumentFragment()
  let last = 0
  for (const { from, to, id, name } of cuts) {
    fragment.append(node.data.slice(last, from))
    const mark = doc.createElement('span')
    mark.setAttribute(MAIL_DATE_ATTRIBUTE, String(id))
    mark.title = label
    if (name === undefined) mark.setAttribute('aria-hidden', 'true')
    else {
      mark.setAttribute('role', 'button')
      mark.setAttribute('tabindex', '0')
      mark.setAttribute('aria-label', name.replace(/\s+/g, ' ').trim())
    }
    mark.textContent = node.data.slice(from, to)
    fragment.append(mark)
    last = to
  }
  fragment.append(node.data.slice(last))
  node.replaceWith(fragment)
}
