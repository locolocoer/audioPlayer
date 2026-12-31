import { describe, it, expect, afterEach } from 'vitest'
import { formatShortcut, displayShortcut } from './shortcutsStore'

describe('快捷键平台适配', () => {
  afterEach(() => {
    window.api.platform = 'win32'
  })

  it('Windows/Linux 使用 Ctrl', () => {
    window.api.platform = 'win32'
    const e = new KeyboardEvent('keydown', { code: 'ArrowRight', ctrlKey: true })
    expect(formatShortcut(e)).toBe('Ctrl+ArrowRight')
    expect(displayShortcut('Ctrl+ArrowRight')).toBe('Ctrl+ArrowRight')
  })

  it('macOS 使用 Command 时按同一份 Ctrl 配置匹配', () => {
    window.api.platform = 'darwin'
    const e = new KeyboardEvent('keydown', { code: 'ArrowRight', metaKey: true })
    expect(formatShortcut(e)).toBe('Ctrl+ArrowRight')
  })

  it('macOS 显示为 ⌘ ⇧ ⌥ 符号', () => {
    window.api.platform = 'darwin'
    expect(displayShortcut('Ctrl+Shift+ArrowLeft')).toBe('⌘⇧←')
    expect(displayShortcut('')).toBe('')
    expect(displayShortcut('Space')).toBe('Space')
  })
})
