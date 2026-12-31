import { create } from 'zustand'

export type ShortcutAction = 'playPause' | 'next' | 'prev' | 'seekForward' | 'seekBackward' | 'volumeUp' | 'volumeDown'

export const SHORTCUT_LABELS: Record<ShortcutAction, string> = {
  playPause: 'shortcut.playPause',
  next: 'shortcut.next',
  prev: 'shortcut.prev',
  seekForward: 'shortcut.seekForward',
  seekBackward: 'shortcut.seekBackward',
  volumeUp: 'shortcut.volumeUp',
  volumeDown: 'shortcut.volumeDown'
}

const DEFAULT_SHORTCUTS: Record<ShortcutAction, string> = {
  playPause: 'Space',
  next: 'Ctrl+ArrowRight',
  prev: 'Ctrl+ArrowLeft',
  seekForward: 'ArrowRight',
  seekBackward: 'ArrowLeft',
  volumeUp: 'ArrowUp',
  volumeDown: 'ArrowDown'
}

const STORAGE_KEY = 'shortcuts'

function load(): Record<ShortcutAction, string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      return { ...DEFAULT_SHORTCUTS, ...parsed }
    }
  } catch { /* ignore */ }
  return { ...DEFAULT_SHORTCUTS }
}

interface ShortcutsState {
  shortcuts: Record<ShortcutAction, string>
  setShortcut: (action: ShortcutAction, keys: string) => void
  resetShortcuts: () => void
}

export const useShortcutsStore = create<ShortcutsState>((set, get) => ({
  shortcuts: load(),
  setShortcut: (action, keys) => {
    const next = { ...get().shortcuts, [action]: keys }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch { /* ignore */ }
    set({ shortcuts: next })
  },
  resetShortcuts: () => {
    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch { /* ignore */ }
    set({ shortcuts: { ...DEFAULT_SHORTCUTS } })
  }
}))

export function formatShortcut(e: KeyboardEvent): string {
  const parts: string[] = []
  // macOS 习惯用 Command；配置里统一记为 Ctrl，同一份快捷键配置可在各平台通用
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl')
  if (e.shiftKey) parts.push('Shift')
  if (e.altKey) parts.push('Alt')
  parts.push(e.code)
  return parts.join('+')
}

/** 把内部存储的快捷键格式转成当前平台的显示文本（macOS 用 ⌘ ⇧ ⌥ 符号） */
export function displayShortcut(combo: string): string {
  if (!combo) return ''
  const isMac = typeof window !== 'undefined' && window.api?.platform === 'darwin'
  if (!isMac) return combo
  const symbols: Record<string, string> = {
    Ctrl: '⌘',
    Shift: '⇧',
    Alt: '⌥',
    ArrowRight: '→',
    ArrowLeft: '←',
    ArrowUp: '↑',
    ArrowDown: '↓'
  }
  return combo.split('+').map((part) => symbols[part] ?? part).join('')
}
