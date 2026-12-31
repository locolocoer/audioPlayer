import fs from 'fs'
import path from 'path'

/** 各平台对应的 ffmpeg 可执行文件名 */
export function ffmpegBinaryName(platform: NodeJS.Platform = process.platform): string {
  return platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
}

/** 系统包管理器常见的 ffmpeg 安装位置（Finder 启动的应用 PATH 里通常没有 /opt/homebrew/bin 等目录） */
export function systemFFmpegCandidates(platform: NodeJS.Platform = process.platform): string[] {
  if (platform === 'darwin') {
    return ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/opt/local/bin/ffmpeg', '/usr/bin/ffmpeg']
  }
  if (platform === 'linux') {
    return ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/snap/bin/ffmpeg']
  }
  return []
}

/**
 * 解析应使用的 ffmpeg：优先应用自带（resources 目录），其次常见系统安装位置，最后交给系统 PATH。
 * 开发态（out/main → ../../resources）、打包态（process.resourcesPath/resources）都覆盖。
 */
export function resolveFFmpeg(platform: NodeJS.Platform = process.platform): string {
  const name = ffmpegBinaryName(platform)
  const dirs: string[] = [
    path.join(__dirname, '..', '..', 'resources'),
    path.join(__dirname, '..', 'resources')
  ]
  if (process.resourcesPath) {
    dirs.push(path.join(process.resourcesPath, 'resources'), process.resourcesPath)
  }
  for (const dir of dirs) {
    try {
      const candidate = path.join(dir, name)
      if (fs.existsSync(candidate)) return candidate
    } catch { /* ignore */ }
  }
  for (const candidate of systemFFmpegCandidates(platform)) {
    try {
      if (fs.existsSync(candidate)) return candidate
    } catch { /* ignore */ }
  }
  return name
}
