export function accountDefaults(options?: {
  locales: { value: string }[]
  time_zones: { value: string }[]
}) {
  const locales = options?.locales ?? []
  const languages = typeof navigator === 'undefined' ? [] : navigator.languages
  const locale = languages
    .map(
      (language) =>
        locales.find((option) => option.value.toLowerCase() === language.toLowerCase())?.value,
    )
    .find(Boolean)
  let zone: string | undefined
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  } catch {}
  return {
    locale: locale ?? null,
    time_zone: options?.time_zones.find((option) => option.value === zone)?.value ?? null,
  }
}
