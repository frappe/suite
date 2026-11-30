const SHORTCUT_HINT =
  /\s*\((?:(?:Shift|Ctrl|Cmd|Alt|⌘|⇧|⌥)\+)*(?:[A-Z!,.;]|Delete|Backspace|Esc(?:ape)?|Enter|Tab|Space|↑\/K|↓\/J)\)$/
export const stripShortcutHint = (label: string) => label.replace(SHORTCUT_HINT, '')
