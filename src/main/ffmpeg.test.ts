import { describe, it, expect } from 'vitest'
import { ffmpegBinaryName, resolveFFmpeg, systemFFmpegCandidates } from './ffmpeg'

describe('ffmpeg 平台适配', () => {
  it('Windows 使用 ffmpeg.exe', () => {
    expect(ffmpegBinaryName('win32')).toBe('ffmpeg.exe')
  })

  it('macOS / Linux 使用无后缀的 ffmpeg', () => {
    expect(ffmpegBinaryName('darwin')).toBe('ffmpeg')
    expect(ffmpegBinaryName('linux')).toBe('ffmpeg')
  })

  it('macOS 回退查找 Homebrew / MacPorts / 系统路径（Finder 启动时 PATH 不含 Homebrew）', () => {
    const candidates = systemFFmpegCandidates('darwin')
    expect(candidates).toContain('/opt/homebrew/bin/ffmpeg')
    expect(candidates).toContain('/usr/local/bin/ffmpeg')
    expect(candidates).toContain('/usr/bin/ffmpeg')
  })

  it('Windows 不查找 Unix 路径', () => {
    expect(systemFFmpegCandidates('win32')).toEqual([])
  })

  it('未内置时回退到系统 PATH 中的 ffmpeg', () => {
    const resolved = resolveFFmpeg('darwin')
    expect(typeof resolved).toBe('string')
    expect(resolved.endsWith('ffmpeg')).toBe(true)
  })
})
