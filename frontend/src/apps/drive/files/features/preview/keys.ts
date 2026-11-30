const OWNS_KEYS = [
  'input',
  'textarea',
  'select',
  '[contenteditable]:not([contenteditable="false"])',
  'video',
  'audio',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[role="tablist"]',
  '[role="radiogroup"]',
  '[role="slider"]',
  '.cm-editor',
].join(', ')

export function arrowsStep(focused: Element | null): boolean {
  if (!focused || focused === document.body) return true
  const plain = focused instanceof HTMLButtonElement || focused instanceof HTMLAnchorElement
  return plain && !focused.closest(OWNS_KEYS)
}

export function escapeLeaves(target: Element | null): boolean {
  if (document.fullscreenElement || target?.closest(OWNS_KEYS)) return false
  return [...document.querySelectorAll('[data-dismissable-layer]')].every(
    (layer) => layer.matches('[role="tooltip"]') || !!layer.querySelector('[role="tooltip"]'),
  )
}
