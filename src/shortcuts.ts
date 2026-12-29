export const defaultShortcut = 'CommandOrControl+Alt+M'
export const shortcutPattern =
  /^(?=CommandOrControl\+|Alt\+)(?:CommandOrControl\+)?(?:Alt\+)?(?:Shift\+)?(?:[A-Z0-9]|F[1-9]|F1[0-2])$/

type KeyInput = Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey'>
export function shortcutFromKey(input: KeyInput, mac: boolean) {
  if ((mac && input.ctrlKey) || (!mac && input.metaKey)) return
  const key = input.code.replace(/^(Key|Digit)/, '')
  const value = [
    (mac ? input.metaKey : input.ctrlKey) && 'CommandOrControl',
    input.altKey && 'Alt',
    input.shiftKey && 'Shift',
    key,
  ]
    .filter(Boolean)
    .join('+')
  return shortcutPattern.test(value) ? value : undefined
}

export function bindShortcut(
  previous: string | undefined,
  next: string,
  register: (key: string) => boolean,
  remove: (key: string) => void,
  persist: () => void,
) {
  const changing = previous !== next
  if (changing && !register(next)) throw Error('Shortcut unavailable')
  try {
    persist()
  } catch (error) {
    if (changing) remove(next)
    throw error
  }
  if (changing && previous) remove(previous)
}
