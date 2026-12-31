import { describe, it, expect, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import TitleBar from './TitleBar'

describe('TitleBar', () => {
  afterEach(() => {
    window.api.platform = 'win32'
  })

  it('Windows/Linux 渲染自绘的最小化/最大化/关闭按钮', () => {
    window.api.platform = 'win32'
    render(<TitleBar />)
    expect(screen.getByTitle('最小化')).toBeInTheDocument()
    expect(screen.getByTitle('最大化')).toBeInTheDocument()
    expect(screen.getByTitle('关闭')).toBeInTheDocument()
  })

  it('macOS 隐藏自绘按钮，使用系统原生红绿灯', () => {
    window.api.platform = 'darwin'
    render(<TitleBar />)
    expect(screen.queryByTitle('最小化')).not.toBeInTheDocument()
    expect(screen.queryByTitle('关闭')).not.toBeInTheDocument()
    expect(document.querySelector('.drag-strip')).toBeInTheDocument()
  })
})
