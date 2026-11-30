export interface VersionDay<Version> {
  label: string
  versions: Version[]
}

const DAY_MS = 86_400_000
const THIS_YEAR: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
const OTHER_YEAR: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }
const TIME: Intl.DateTimeFormatOptions = { timeStyle: 'short' }

interface Dated {
  creation: string | null
}

interface Named extends Dated {
  label: string | null
}

function takenAt(version: Dated) {
  if (!version.creation) {
    return null
  }

  const date = new Date(version.creation)
  return Number.isFinite(date.getTime()) ? date : null
}

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

function dayLabel(version: Dated, now: Date) {
  const date = takenAt(version)
  if (!date) {
    return ''
  }

  const days = Math.round((startOfDay(now) - startOfDay(date)) / DAY_MS)
  if (days === 0) {
    return 'Today'
  }

  if (days === 1) {
    return 'Yesterday'
  }

  const isThisYear = date.getFullYear() === now.getFullYear()
  const format = isThisYear ? THIS_YEAR : OTHER_YEAR
  return new Intl.DateTimeFormat(undefined, format).format(date)
}

export function versionDays<Version extends Dated>(
  versions: Version[],
  now = new Date(),
): VersionDay<Version>[] {
  const days: VersionDay<Version>[] = []
  for (const version of versions) {
    const label = dayLabel(version, now)
    const latest = days.at(-1)
    if (latest?.label === label) {
      latest.versions.push(version)
    } else {
      days.push({ label, versions: [version] })
    }
  }

  return days
}

export function versionTime(version: Dated) {
  const date = takenAt(version)
  if (!date) {
    return ''
  }

  return new Intl.DateTimeFormat(undefined, TIME).format(date)
}

export function versionTitle(version: Named, now = new Date()) {
  if (version.label) {
    return version.label
  }

  return [dayLabel(version, now), versionTime(version)].filter(Boolean).join(', ')
}

export function dayOrTime(dated: Dated, now = new Date()) {
  const day = dayLabel(dated, now)
  if (day === 'Today') {
    return versionTime(dated)
  }

  return day
}
