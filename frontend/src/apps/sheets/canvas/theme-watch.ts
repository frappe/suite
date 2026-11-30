export function watchTheme(onChange: () => void): () => void {
  const root = document.documentElement
  let theme = root.getAttribute('data-theme')
  const observer = new MutationObserver(() => {
    const next = root.getAttribute('data-theme')
    if (next === theme) return
    theme = next
    onChange()
  })
  observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] })
  return () => observer.disconnect()
}
