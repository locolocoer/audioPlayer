import { app, BrowserWindow, shell, ipcMain, Menu, protocol, Tray, globalShortcut, screen } from 'electron'
import { autoUpdater } from 'electron-updater'
import { join } from 'path'
import fs from 'fs'
import path from 'path'
import os from 'os'
import crypto from 'crypto'
import { execFile } from 'child_process'
import { pathToFileURL } from 'url'
import { registerIpcHandlers } from './ipc'
import { initDatabase, closeDatabase, getAllWebDAVConfigs } from './database'
import { setupFolderWatchers, closeFolderWatchers } from './folderWatch'
import { buildBaseUrl, createWebDAVClient, downloadFile } from './webdav'
import { setMainLang, getMainLang, mt } from './i18n'
import { loadAiConfig, getAiConfig, saveAiConfig, aiChat, aiChatStream, testAiConnection } from './ai'
import type { UpdateStatus } from './types'
import { resolveFFmpeg } from './ffmpeg'

declare const __COMMIT__: string

// 全局兜底：任何未捕获异常/拒绝只记录日志，不弹「主进程错误」框导致中断
process.on('uncaughtException', (err) => {
  console.error('[Main] 未捕获异常:', err)
})
process.on('unhandledRejection', (reason) => {
  console.error('[Main] 未处理的 Promise 拒绝:', reason)
})

// 沿用既有数据目录名（Windows/Linux 已有 feiyu-music 数据目录，不能改名）；
// macOS 为新增平台，使用 productName（FeiYu Music），与菜单栏/应用名保持一致
if (process.platform !== 'darwin') app.setName('feiyu-music')

// E2E 测试支持：指向临时 userData，自动化测试不污染真实数据库/设置
if (process.env.FEIYU_TEST_USERDATA) {
  app.setPath('userData', process.env.FEIYU_TEST_USERDATA)
}

let mainWindow: BrowserWindow | null = null
let bootT0 = 0
let miniWindow: BrowserWindow | null = null
let lyricsWindow: BrowserWindow | null = null
let tray: Tray | null = null
const tempDir = path.join(os.tmpdir(), 'audioplayer-cache')
const coversDir = path.join(app.getPath('userData'), 'covers')

let closeBehavior: 'quit' | 'tray' = 'quit'
let isQuitting = false
const isMac = process.platform === 'darwin'

function appSettingsPath(): string {
  return path.join(app.getPath('userData'), 'app-settings.json')
}

function loadAppSettings(): void {
  try {
    const raw = fs.readFileSync(appSettingsPath(), 'utf-8')
    const s = JSON.parse(raw)
    if (s.closeBehavior === 'quit' || s.closeBehavior === 'tray') closeBehavior = s.closeBehavior
    if (s.lang === 'zh' || s.lang === 'en') setMainLang(s.lang)
  } catch { /* ignore */ }
}

function saveAppSettings(): void {
  try {
    fs.writeFileSync(appSettingsPath(), JSON.stringify({ closeBehavior, lang: getMainLang() }))
  } catch { /* ignore */ }
}

function windowStatePath(): string {
  return path.join(app.getPath('userData'), 'window-state.json')
}

function loadWindowState(): { width?: number; height?: number; x?: number; y?: number } {
  try {
    const raw = fs.readFileSync(windowStatePath(), 'utf-8')
    const s = JSON.parse(raw)
    if (!s || !s.width || !s.height) return {}
    const { workArea } = screen.getPrimaryDisplay()
    // 全屏/最大化留下的尺寸（≈屏幕大小）：不恢复，改用默认窗口，避免“一启动就顶满屏幕”
    const looksFull = s.width >= workArea.width - 8 || s.height >= workArea.height - 8
    if (looksFull) {
      const width = Math.min(1200, workArea.width)
      const height = Math.min(800, workArea.height)
      return {
        width,
        height,
        x: workArea.x + Math.round((workArea.width - width) / 2),
        y: workArea.y + Math.round((workArea.height - height) / 2)
      }
    }
    // 其余情况：尺寸与位置都夹在屏幕工作区内，避免窗口跑到屏幕外/超出范围
    const width = Math.min(Math.max(800, s.width), workArea.width)
    const height = Math.min(Math.max(600, s.height), workArea.height)
    const x = Math.max(workArea.x, Math.min(typeof s.x === 'number' ? s.x : workArea.x, workArea.x + workArea.width - width))
    const y = Math.max(workArea.y, Math.min(typeof s.y === 'number' ? s.y : workArea.y, workArea.y + workArea.height - height))
    return { width, height, x, y }
  } catch { /* ignore */ }
  return {}
}

function saveWindowState(win: BrowserWindow): void {
  try {
    if (win.isDestroyed() || win.isFullScreen() || win.isMinimized() || win.isMaximized()) return
    fs.writeFileSync(windowStatePath(), JSON.stringify(win.getBounds()))
  } catch { /* ignore */ }
}

function getMainWindow(): BrowserWindow | null {
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow
  return BrowserWindow.getAllWindows().find(
    (w) => w !== miniWindow && w !== lyricsWindow && !w.isDestroyed()
  ) || null
}

function sendPlayerCommand(cmd: string): void {
  const win = getMainWindow()
  if (win) {
    win.webContents.send('player:command', cmd)
  }
}

function sendUpdateStatus(payload: UpdateStatus): void {
  const win = getMainWindow()
  if (win && !win.isDestroyed()) {
    win.webContents.send('update:status', payload)
  }
}

let currentFeed: 'oss' | 'github' = 'oss'

function useOssFeed(): void {
  currentFeed = 'oss'
  autoUpdater.setFeedURL({
    provider: 'generic',
    url: 'https://fryappstore.oss-cn-beijing.aliyuncs.com/frymusic/'
  })
}

function useGitHubFeed(): void {
  currentFeed = 'github'
  autoUpdater.setFeedURL({
    provider: 'github',
    owner: 'locolocoer',
    repo: 'audioPlayer'
  })
}

function setupAutoUpdater(): void {
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true

  // 优先使用阿里云 OSS 国内源，失败时回退到 GitHub
  useOssFeed()

  autoUpdater.on('checking-for-update', () => {
    sendUpdateStatus({ state: 'checking' })
  })
  autoUpdater.on('update-available', (info) => {
    sendUpdateStatus({ state: 'available', version: info.version })
  })
  autoUpdater.on('update-not-available', () => {
    sendUpdateStatus({ state: 'not-available' })
  })
  autoUpdater.on('download-progress', (p) => {
    sendUpdateStatus({ state: 'downloading', percent: Math.round(p.percent), message: `${p.transferred}/${p.total}` })
  })
  autoUpdater.on('update-downloaded', (info) => {
    sendUpdateStatus({ state: 'downloaded', version: info.version })
  })
  autoUpdater.on('error', (err) => {
    const msg = err && err.message ? err.message : String(err)
    if (currentFeed === 'oss') {
      console.log(`[Updater] OSS 源失败，回退到 GitHub：${msg}`)
      useGitHubFeed()
      autoUpdater.checkForUpdates().catch(() => {
        sendUpdateStatus({ state: 'error', message: msg })
      })
      return
    }
    sendUpdateStatus({ state: 'error', message: msg })
  })
}

function registerUpdateIpc(): void {
  ipcMain.handle('app:info', () => ({
    name: '飞鱼音乐',
    version: app.getVersion(),
    commit: __COMMIT__,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node
  }))

  ipcMain.handle('update:check', async () => {
    if (!app.isPackaged) {
      sendUpdateStatus({ state: 'dev' })
      return false
    }
    try {
      await autoUpdater.checkForUpdates()
      return true
    } catch (err) {
      sendUpdateStatus({ state: 'error', message: err instanceof Error ? err.message : String(err) })
      return false
    }
  })

  ipcMain.handle('update:install', () => {
    if (!app.isPackaged) return false
    setImmediate(() => autoUpdater.quitAndInstall())
    return true
  })
}

function toggleWindowVisibility(): void {
  const win = getMainWindow()
  if (!win) {
    createWindow()
    return
  }
  if (win.isVisible()) {
    win.hide()
  } else {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }
}

// macOS 必须有应用菜单，否则 Cmd+C/V/Q 等系统级快捷键与「关于/隐藏/退出」都不可用
function setupAppMenu(): void {
  if (!isMac) {
    // Windows/Linux 沿用无菜单栏的界面
    Menu.setApplicationMenu(null)
    return
  }
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: 'about', label: mt('menu.about') },
        { type: 'separator' },
        { role: 'hide', label: mt('menu.hide') },
        { role: 'hideOthers', label: mt('menu.hideOthers') },
        { role: 'unhide', label: mt('menu.showAll') },
        { type: 'separator' },
        { role: 'quit', label: mt('menu.quit') }
      ]
    },
    { role: 'editMenu' },
    {
      label: mt('menu.playback'),
      submenu: [
        { label: mt('tray.playPause'), click: () => sendPlayerCommand('toggle') },
        { label: mt('tray.prev'), click: () => sendPlayerCommand('prev') },
        { label: mt('tray.next'), click: () => sendPlayerCommand('next') }
      ]
    },
    { role: 'viewMenu' },
    { role: 'windowMenu' }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function trayMenu(): Menu {
  return Menu.buildFromTemplate([
    { label: mt('tray.showHide'), click: () => toggleWindowVisibility() },
    { type: 'separator' },
    { label: mt('tray.playPause'), click: () => sendPlayerCommand('toggle') },
    { label: mt('tray.prev'), click: () => sendPlayerCommand('prev') },
    { label: mt('tray.next'), click: () => sendPlayerCommand('next') },
    { type: 'separator' },
    { label: mt('tray.quit'), click: () => app.quit() }
  ])
}

function createTray(): void {
  // macOS 使用模板图标（适配深浅色菜单栏与 Retina），其余平台使用 .ico
  const icon = isMac
    ? (findResourceFile('trayTemplate.png') || findResourceFile('icon.png'))
    : findResourceFile('icon.ico')
  if (!icon) return
  tray = new Tray(icon)
  tray.setToolTip('飞鱼音乐')
  tray.on('click', () => toggleWindowVisibility())
  if (isMac) {
    // macOS：左键切换显示/隐藏，右键（Ctrl+点击）弹出菜单
    tray.on('right-click', () => tray?.popUpContextMenu(trayMenu()))
  } else {
    tray.setContextMenu(trayMenu())
  }
}

function refreshTray(): void {
  if (tray && !isMac) tray.setContextMenu(trayMenu())
}

function registerGlobalShortcuts(): void {
  const defs: [string, string][] = [
    ['MediaPlayPause', 'toggle'],
    ['MediaNextTrack', 'next'],
    ['MediaPreviousTrack', 'prev']
  ]
  for (const [accelerator, cmd] of defs) {
    try {
      globalShortcut.register(accelerator, () => sendPlayerCommand(cmd))
    } catch { /* ignore */ }
  }
}



function findResourceFile(name: string): string | null {
  const devPath = path.join(__dirname, '..', '..', 'resources', name)
  if (fs.existsSync(devPath)) return devPath
  if (process.resourcesPath) {
    const bundled = path.join(process.resourcesPath, 'resources', name)
    if (fs.existsSync(bundled)) return bundled
    const legacy = path.join(process.resourcesPath, name)
    if (fs.existsSync(legacy)) return legacy
  }
  return null
}

function createWindow(): void {
  const iconPath = findResourceFile('icon.ico')
  const saved = loadWindowState()
  mainWindow = new BrowserWindow({
    // 不再限制最大宽度：宽屏（1920/2K/4K）下最大化/全屏时窗口应占满屏幕
    width: saved.width || 1200,
    height: saved.height || 800,
    x: saved.x,
    y: saved.y,
    minWidth: 800,
    minHeight: 600,
    title: '飞鱼音乐',
    icon: iconPath ?? undefined,
    // macOS 使用原生红绿灯（隐藏式标题栏）；Windows/Linux 无边框 + 自绘按钮
    ...(isMac
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 16, y: 12 } }
      : { frame: false }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  mainWindow.on('ready-to-show', () => {
    if (bootT0) console.log(`[Boot] ready-to-show ${Date.now() - bootT0}ms`)
    mainWindow?.show()
  })

  mainWindow.on('closed', () => { mainWindow = null })

  let boundsTimer: ReturnType<typeof setTimeout> | null = null
  const onBoundsChange = (): void => {
    if (boundsTimer) clearTimeout(boundsTimer)
    boundsTimer = setTimeout(() => { if (mainWindow) saveWindowState(mainWindow) }, 500)
  }
  mainWindow.on('resize', onBoundsChange)
  mainWindow.on('move', onBoundsChange)
  mainWindow.on('maximize', () => mainWindow?.webContents.send('window:maximized', true))
  mainWindow.on('unmaximize', () => mainWindow?.webContents.send('window:maximized', false))
  mainWindow.on('close', (e) => {
    if (mainWindow) saveWindowState(mainWindow)
    if (closeBehavior === 'tray' && !isQuitting) {
      e.preventDefault()
      mainWindow?.hide()
    }
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })
  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function createMiniWindow(): void {
  if (miniWindow && !miniWindow.isDestroyed()) {
    miniWindow.show()
    miniWindow.focus()
    return
  }
  miniWindow = new BrowserWindow({
    width: 380,
    height: 88,
    alwaysOnTop: true,
    resizable: false,
    frame: false,
    skipTaskbar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  miniWindow.setAlwaysOnTop(true, 'floating')
  if (isMac) miniWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  if (process.env.ELECTRON_RENDERER_URL) {
    miniWindow.loadURL(process.env.ELECTRON_RENDERER_URL + '#mini')
  } else {
    miniWindow.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'mini' })
  }
  miniWindow.on('closed', () => { miniWindow = null })
}

function lyricsWindowStatePath(): string {
  return path.join(app.getPath('userData'), 'lyrics-window-state.json')
}

function createLyricsWindow(): void {
  if (lyricsWindow && !lyricsWindow.isDestroyed()) {
    lyricsWindow.show()
    return
  }
  const win = BrowserWindow.getAllWindows().find((w) => w !== miniWindow && !w.isDestroyed())
  const bounds: Electron.Rectangle = win?.getBounds() || { x: 0, y: 0, width: 1200, height: 800 }
  const lw = Math.min(900, Math.max(480, bounds.width - 200))
  let savedPos: { x?: number; y?: number } = {}
  try {
    const raw = fs.readFileSync(lyricsWindowStatePath(), 'utf-8')
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed.x === 'number' && typeof parsed.y === 'number') savedPos = parsed
  } catch { /* ignore */ }
  const display = screen.getDisplayMatching(bounds)
  lyricsWindow = new BrowserWindow({
    width: lw,
    height: 96,
    x: savedPos.x ?? Math.round(bounds.x + (bounds.width - lw) / 2),
    y: savedPos.y ?? Math.max(24, Math.round(display.workArea.y + display.workArea.height * 0.78)),
    alwaysOnTop: true,
    transparent: true,
    frame: false,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    // macOS 用 panel 让桌面歌词能浮在全屏应用之上
    ...(isMac ? { type: 'panel' as const } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  lyricsWindow.setAlwaysOnTop(true, 'screen-saver')
  if (isMac) {
    // 切到其他桌面/全屏应用时桌面歌词依然可见
    lyricsWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  }
  if (process.env.ELECTRON_RENDERER_URL) {
    lyricsWindow.loadURL(process.env.ELECTRON_RENDERER_URL + '#lyrics')
  } else {
    lyricsWindow.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'lyrics' })
  }
  let lyrTimer: ReturnType<typeof setTimeout> | null = null
  const onLyrMove = (): void => {
    if (lyrTimer) clearTimeout(lyrTimer)
    lyrTimer = setTimeout(() => {
      if (lyricsWindow && !lyricsWindow.isDestroyed()) {
        try {
          fs.writeFileSync(lyricsWindowStatePath(), JSON.stringify(lyricsWindow.getBounds()))
        } catch { /* ignore */ }
      }
    }, 300)
  }
  lyricsWindow.on('moved', onLyrMove)
  lyricsWindow.on('closed', () => { lyricsWindow = null })
}

function registerWindowIpc(): void {
  ipcMain.handle('window:mini', (_e, open: boolean) => {
    if (open) createMiniWindow()
    else if (miniWindow && !miniWindow.isDestroyed()) miniWindow.close()
    return true
  })

  ipcMain.handle('window:lyrics', (_e, open: boolean) => {
    if (open) {
      const wasOpen = lyricsWindow && !lyricsWindow.isDestroyed()
      createLyricsWindow()
      const resync = (): void => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('lyrics:resync')
        }
      }
      if (wasOpen) {
        // 窗口已存在：立即让主窗口重发当前歌词
        resync()
      } else if (lyricsWindow && !lyricsWindow.isDestroyed()) {
        // 新窗口：等渲染完成、订阅就绪后再重发
        lyricsWindow.webContents.once('did-finish-load', resync)
      }
    } else if (lyricsWindow && !lyricsWindow.isDestroyed()) lyricsWindow.close()
    return true
  })

  ipcMain.handle('window:setFullscreen', (_e, fullscreen: boolean) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      // 已不再限制最大宽度，直接切换全屏即可
      mainWindow.setFullScreen(fullscreen)
      return true
    }
    return false
  })

  ipcMain.handle('window:minimize', () => {
    mainWindow?.minimize()
    return true
  })

  ipcMain.handle('window:toggleMaximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMaximized()) mainWindow.unmaximize()
      else mainWindow.maximize()
    }
    return true
  })

  ipcMain.handle('window:close', () => {
    mainWindow?.close()
    return true
  })

  ipcMain.handle('window:isMaximized', () => (mainWindow && !mainWindow.isDestroyed()) ? mainWindow.isMaximized() : false)

  ipcMain.handle('player:sendCommand', (_e, cmd: string) => {
    sendPlayerCommand(cmd)
    return true
  })
}

function registerLyricsIpc(): void {
  ipcMain.on('lyrics:sync', (_e, trackId: number, lrcText: string) => {
    if (lyricsWindow && !lyricsWindow.isDestroyed()) {
      lyricsWindow.webContents.send('lyrics:sync-broadcast', { trackId, lrcText })
    }
  })
  ipcMain.on('lyrics:time', (_e, trackId: number, time: number) => {
    if (lyricsWindow && !lyricsWindow.isDestroyed()) {
      lyricsWindow.webContents.send('lyrics:time-broadcast', { trackId, time })
    }
  })
  ipcMain.on('lyrics:paused', (_e, paused: boolean) => {
    if (lyricsWindow && !lyricsWindow.isDestroyed()) {
      lyricsWindow.webContents.send('lyrics:paused-broadcast', paused)
    }
  })
}

function registerSystemIpc(): void {
  ipcMain.handle('app:getAutoLaunch', () => {
    return app.getLoginItemSettings().openAtLogin
  })
  ipcMain.handle('app:setAutoLaunch', (_e, enabled: boolean) => {
    app.setLoginItemSettings({ openAtLogin: !!enabled })
    return true
  })

  ipcMain.handle('ai:getConfig', () => getAiConfig())
  ipcMain.handle('ai:setConfig', (_e, cfg: Parameters<typeof saveAiConfig>[0]) => {
    saveAiConfig(cfg)
    return true
  })
  ipcMain.handle('ai:test', async (_e, cfg?: Parameters<typeof saveAiConfig>[0]) => testAiConnection(cfg))
  ipcMain.handle('ai:chat', async (_e, messages: Parameters<typeof aiChat>[0], opts?: Parameters<typeof aiChat>[1]) => {
    const cfg = getAiConfig()
    console.log(`[AI] chat called, enabled=${cfg.enabled}, hasKey=${!!cfg.apiKey}, msgs=${messages?.length ?? 0}`)
    return aiChat(messages, opts)
  })
  ipcMain.on('ai:chat-stream', async (e, messages: Parameters<typeof aiChat>[0], opts?: Parameters<typeof aiChat>[1]) => {
    // 合并推送：DeepSeek 推理模型思考内容逐字到达（数千次），直接转发会塞爆渲染进程，
    // 每 30ms 批量发一次，保持流畅的打字机效果
    let timer: NodeJS.Timeout | null = null
    let pending: { reasoning?: string; content?: string } = {}
    const flush = (): void => {
      timer = null
      if (e.sender.isDestroyed()) return
      console.log(`[AI-MAIN] flush reasoning=${(pending.reasoning || '').length} content=${(pending.content || '').length}`)
      e.sender.send('ai:chat-stream-chunk', pending)
      pending = {}
    }
    const r = await aiChatStream(messages, opts, (part) => {
      if (part.reasoning) pending.reasoning = (pending.reasoning || '') + part.reasoning
      if (part.content) pending.content = (pending.content || '') + part.content
      if (!timer) timer = setTimeout(flush, 30)
    })
    if (timer) clearTimeout(timer)
    if (Object.keys(pending).length > 0) flush()
    if (!e.sender.isDestroyed()) e.sender.send('ai:chat-stream-end', r)
  })

  ipcMain.handle('app:getCloseBehavior', () => closeBehavior)
  ipcMain.handle('app:setCloseBehavior', (_e, v: string) => {
    if (v === 'quit' || v === 'tray') {
      closeBehavior = v
      saveAppSettings()
    }
    return closeBehavior
  })

  ipcMain.handle('app:getLang', () => getMainLang())
  ipcMain.handle('app:quit', () => {
    app.quit()
    return true
  })
  ipcMain.handle('app:setLang', (_e, v: string) => {
    if (v === 'zh' || v === 'en') {
      setMainLang(v)
      saveAppSettings()
      refreshTray()
      setupAppMenu()
      // 桌面歌词是独立窗口，语言切换后同步其界面文案
      if (lyricsWindow && !lyricsWindow.isDestroyed()) {
        lyricsWindow.webContents.send('i18n:lang', v)
      }
    }
    return getMainLang()
  })
}

// 跳过 44 字节 WAV 头，把 DTS 负载流式写入 .dts 文件（不整文件读入内存，
// 大文件时避免内存暴涨；失败时正常 reject，不会让 Promise 悬挂）
function writeDtsPayload(inputPath: string, dtsPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const src = fs.createReadStream(inputPath, { start: 44 })
    const dst = fs.createWriteStream(dtsPath)
    let settled = false
    const fail = (err: Error): void => {
      if (settled) return
      settled = true
      try { src.destroy() } catch { /* ignore */ }
      try { dst.destroy() } catch { /* ignore */ }
      reject(err)
    }
    src.on('error', fail)
    dst.on('error', fail)
    dst.on('finish', () => {
      if (!settled) { settled = true; resolve() }
    })
    src.pipe(dst)
  })
}

function transcodeToPCM(inputPath: string, outputPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(resolveFFmpeg(), [
      '-y', '-i', inputPath, '-acodec', 'pcm_s16le', '-ar', '44100', '-ac', '2', outputPath
    ], { timeout: 120000 }, (err) => {
      if (!err) { resolve(); return }
      // ffmpeg 直接转码失败：尝试 DTS-in-WAV 兜底
      const dtsPath = inputPath + '.dts'
      writeDtsPayload(inputPath, dtsPath).then(() => {
        execFile(resolveFFmpeg(), [
          '-y', '-f', 'dts', '-i', dtsPath, '-acodec', 'pcm_s16le', '-ar', '44100', '-ac', '2', outputPath
        ], { timeout: 120000 }, (err2) => {
          try { fs.unlinkSync(dtsPath) } catch { /* ignore */ }
          if (err2) reject(err2)
          else resolve()
        })
      }).catch((e2) => {
        try { fs.unlinkSync(dtsPath) } catch { /* ignore */ }
        reject(e2)
      })
    })
  })
}

function registerLocalMediaProtocol(): void {
  protocol.handle('local-media', async (request) => {
    try {
      const filePath = path.join(tempDir, new URL(request.url).hostname)
      if (!fs.existsSync(filePath)) return new Response('Not found', { status: 404 })
      const buf = await fs.promises.readFile(filePath)
      return new Response(buf, {
        status: 200,
        headers: { 'Content-Type': 'audio/wav', 'Content-Length': String(buf.length) }
      })
    } catch {
      return new Response('Error', { status: 500 })
    }
  })
}

function registerWebDAVMediaProtocol(): void {
  protocol.handle('webdav-media', async (request) => {
    try {
      const url = new URL(request.url)
      const configId = url.hostname
      const filePath = decodeURIComponent(url.pathname.replace(/^\//, ''))
      const config = getAllWebDAVConfigs().find((c) => c.id === configId && c.sourceType === 'webdav')
      if (!config) return new Response('Not found', { status: 404 })

      const baseUrl = buildBaseUrl(config).replace(/\/+$/, '')
      const fullUrl = `${baseUrl}/${filePath.replace(/^\/+/, '')}`
      const auth = 'Basic ' + Buffer.from(`${config.username}:${config.password}`).toString('base64')

      const headers: Record<string, string> = { Authorization: auth }
      const range = request.headers.get('Range')
      if (range) headers.Range = range

      const res = await fetch(fullUrl, { headers })
      if (!res.body) return new Response('Empty response', { status: 500 })
      if (res.status !== 200 && res.status !== 206) {
        return new Response('Upstream error', { status: res.status })
      }

      const respHeaders: Record<string, string> = { 'Accept-Ranges': 'bytes' }
      const contentRange = res.headers.get('Content-Range')
      const contentLength = res.headers.get('Content-Length')
      const contentType = res.headers.get('Content-Type') || 'application/octet-stream'
      if (contentRange) respHeaders['Content-Range'] = contentRange
      if (contentLength) respHeaders['Content-Length'] = contentLength
      respHeaders['Content-Type'] = contentType

      return new Response(res.body, { status: res.status, headers: respHeaders })
    } catch {
      return new Response('Error', { status: 500 })
    }
  })
}

function getCacheKey(configId: string, filePath: string, ext?: string): string {
  const useExt = ext || path.extname(filePath)
  const hash = crypto.createHash('sha1').update(filePath).digest('hex').substring(0, 16)
  return configId + '_' + hash + useExt
}

function registerPlayerIpc(): void {
  if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true })

  ipcMain.handle('player:getAudioPath', async (_event, configId: string, filePath: string) => {
    console.log(`[Player] getAudioPath: configId=${configId}`)
    try {
      const configs = getAllWebDAVConfigs()
      const config = configs.find((c) => c.id === configId)
      if (!config) return { error: 'Config not found' }

      if (config.sourceType === 'local') {
        if (fs.existsSync(filePath)) {
          console.log(`[Player] LOCAL: "${filePath}"`)
          return { localUrl: pathToFileURL(filePath).toString() }
        }
        return { error: 'File not found' }
      }

      // WebDAV 流式播放：直接代理 Range 请求，不再整文件下载缓存
      console.log(`[Player] WEBDAV STREAM: "${filePath}"`)
      return { localUrl: `webdav-media://${configId}/${encodeURIComponent(filePath)}` }
    } catch (err) {
      return { error: (err instanceof Error ? err.message : String(err)) }
    }
  })

  ipcMain.handle('player:getCover', async (_event, configId: string, filePath: string) => {
    try {
      const baseKey = getCacheKey(configId, filePath)
      const jpgPath = path.join(coversDir, baseKey + '.jpg')
      const pngPath = path.join(coversDir, baseKey + '.png')

      // 磁盘缓存命中，直接返回，避免重新解析音频文件
      if (fs.existsSync(jpgPath) && fs.statSync(jpgPath).size > 0) {
        return { data: Array.from(fs.readFileSync(jpgPath)), format: 'image/jpeg' }
      }
      if (fs.existsSync(pngPath) && fs.statSync(pngPath).size > 0) {
        return { data: Array.from(fs.readFileSync(pngPath)), format: 'image/png' }
      }

      const configs = getAllWebDAVConfigs()
      const config = configs.find((c) => c.id === configId)

      let targetPath: string
      if (config?.sourceType === 'local') {
        targetPath = filePath
      } else {
        const cacheKey = getCacheKey(configId, filePath)
        const cachedPath = path.join(tempDir, cacheKey)
        if (fs.existsSync(cachedPath) && fs.statSync(cachedPath).size >= 1024) {
          targetPath = cachedPath
        } else {
          if (!config) return { data: [], format: '' }
          const client = createWebDAVClient(config)
          const buffer = await downloadFile(client, filePath)
          if (buffer.length < 1024) return { data: [], format: '' }
          fs.writeFileSync(cachedPath, buffer)
          targetPath = cachedPath
        }
      }

      const musicMetadata = await import('music-metadata')
      const metadata = await musicMetadata.parseFile(targetPath)
      const picture = metadata.common.picture?.[0]
      if (picture) {
        const format = picture.format || 'image/jpeg'
        const buf = Buffer.from(picture.data as Buffer)
        try {
          if (!fs.existsSync(coversDir)) fs.mkdirSync(coversDir, { recursive: true })
          const ext = format.includes('png') ? '.png' : '.jpg'
          fs.writeFileSync(path.join(coversDir, baseKey + ext), buf)
        } catch { /* 缓存写失败忽略 */ }
        return { data: Array.from(buf), format }
      }
      return { data: [], format: '' }
    } catch {
      return { data: [], format: '' }
    }
  })

  ipcMain.handle('player:getLrc', async (_event, configId: string, filePath: string) => {
    try {
      const configs = getAllWebDAVConfigs()
      const config = configs.find((c) => c.id === configId)
      console.log(`[Lrc] request: configId=${configId} path=${filePath}`)

      let targetPath: string
      if (config?.sourceType === 'local') {
        targetPath = filePath
      } else {
        const cacheKey = getCacheKey(configId, filePath)
        const cachedPath = path.join(tempDir, cacheKey)
        if (fs.existsSync(cachedPath) && fs.statSync(cachedPath).size >= 1024) {
          targetPath = cachedPath
        } else {
          if (!config) return { text: '' }
          console.log(`[Lrc] downloading audio: ${filePath}`)
          const client = createWebDAVClient(config)
          const buffer = await downloadFile(client, filePath)
          if (buffer.length < 1024) return { text: '' }
          fs.writeFileSync(cachedPath, buffer)
          targetPath = cachedPath
        }
      }

      // 快路径：本地文件先检查外部 .lrc，命中直接返回，避免解析整个音频文件
      if (config?.sourceType === 'local') {
        const lrcPath = filePath.replace(/\.[^.]+$/, '.lrc')
        if (fs.existsSync(lrcPath)) {
          const text = fs.readFileSync(lrcPath, 'utf-8')
          if (text.length > 0) {
            console.log(`[Lrc] found external .lrc (fast path): ${text.length} chars`)
            return { text }
          }
        }
      }

      const musicMetadata = await import('music-metadata')
      const metadata = await musicMetadata.parseFile(targetPath, { skipCovers: true })
      const lyricsItem = metadata.common.lyrics?.[0]

      if (lyricsItem) {
        let lrcText = ''

        if ((lyricsItem as { syncText?: { timestamp: number; text: string }[] }).syncText) {
          const syncText = (lyricsItem as { syncText: { timestamp: number; text: string }[] }).syncText
          const lines: string[] = []
          for (const item of syncText) {
            const embedded = item.text.match(/^((?:\[\d+:\d+\.\d+\])+)/)
            const cleanText = item.text.replace(/^(\[\d+:\d+\.\d+\])+\s*/, '').trim()
            if (!cleanText) continue

            if (embedded) {
              const re = /\[(\d+):(\d+\.\d+)\]/g
              let m: RegExpExecArray | null
              while ((m = re.exec(embedded[1])) !== null) {
                const mins = parseInt(m[1], 10)
                const secs = parseFloat(m[2]).toFixed(2)
                lines.push(`[${String(mins).padStart(2, '0')}:${String(secs).padStart(5, '0')}]${cleanText}`)
              }
            } else {
              const secs = item.timestamp / 1000
              const mins = Math.floor(secs / 60)
              const remain = (secs % 60).toFixed(2)
              lines.push(`[${String(mins).padStart(2, '0')}:${String(remain).padStart(5, '0')}]${cleanText}`)
            }
          }
          lrcText = lines.join('\n')
          console.log(`[Lrc] found SYLT lyrics: ${lines.length} lines`)
        } else if (typeof (lyricsItem as { text: string }).text === 'string') {
          lrcText = (lyricsItem as { text: string }).text
          console.log(`[Lrc] found USLT lyrics: ${lrcText.length} chars`)
        } else if (typeof lyricsItem === 'string') {
          lrcText = lyricsItem
          console.log(`[Lrc] found raw lyrics: ${lrcText.length} chars`)
        }

        if (lrcText.length > 10) {
          return { text: lrcText }
        }
      }
      console.log('[Lrc] no embedded lyrics, trying .lrc file')

      const lrcPath = filePath.replace(/\.[^.]+$/, '.lrc')
      if (config?.sourceType === 'local') {
        if (fs.existsSync(lrcPath)) {
          const text = fs.readFileSync(lrcPath, 'utf-8')
          console.log(`[Lrc] found external .lrc: ${text.length} chars`)
          return { text }
        }
      } else if (config) {
        try {
          const client = createWebDAVClient(config)
          const buffer = await downloadFile(client, lrcPath)
          if (buffer.length > 10) {
            const text = buffer.toString('utf-8')
            console.log(`[Lrc] found external .lrc: ${text.length} chars`)
            return { text }
          }
        } catch { /* no external lrc */ }
      }

      console.log('[Lrc] no lyrics found')
      return { text: '' }
    } catch (err) {
      console.error('[Lrc] error:', err)
      return { text: '' }
    }
  })

  ipcMain.handle('player:getFallbackAudio', async (_event, configId: string, filePath: string) => {
    try {
      const configs = getAllWebDAVConfigs()
      const config = configs.find((c) => c.id === configId)
      if (!config) return { error: 'Config not found' }

      let inputPath: string
      if (config.sourceType === 'local') {
        if (!fs.existsSync(filePath)) return { error: 'File not found' }
        inputPath = filePath
      } else {
        if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true })
        const cacheKey = getCacheKey(configId, filePath)
        const cachedPath = path.join(tempDir, cacheKey)
        if (!fs.existsSync(cachedPath) || fs.statSync(cachedPath).size < 1024) {
          try { fs.unlinkSync(cachedPath) } catch { /* ignore */ }
          const client = createWebDAVClient(config)
          const buffer = await downloadFile(client, filePath)
          if (buffer.length < 1024) return { error: 'Invalid audio data' }
          fs.writeFileSync(cachedPath, buffer)
        }
        inputPath = cachedPath
      }

      const pcmKey = getCacheKey(configId, filePath, '.pcm.wav')
      const pcmPath = path.join(tempDir, pcmKey)
      if (!fs.existsSync(pcmPath) || fs.statSync(pcmPath).size < 1024) {
        try { fs.unlinkSync(pcmPath) } catch { /* ignore */ }
        console.log(`[Player] 转码兜底: ${filePath}`)
        await transcodeToPCM(inputPath, pcmPath)
      }
      if (!fs.existsSync(pcmPath) || fs.statSync(pcmPath).size < 1024) {
        return { error: 'Transcode failed' }
      }
      return { localUrl: `local-media://${pcmKey}` }
    } catch (err) {
      return { error: (err instanceof Error ? err.message : String(err)) }
    }
  })
}

app.whenReady().then(async () => {
  const bootStart = Date.now()
  bootT0 = bootStart
  console.log('[Player] 飞鱼音乐启动中...')
  if (!isMac) app.setAppUserModelId('com.feiYuMusic.app')
  setupAppMenu()
  await initDatabase()
  console.log(`[Boot] initDatabase ${Date.now() - bootStart}ms`)
  loadAppSettings()
  loadAiConfig()
  registerIpcHandlers()
  registerLocalMediaProtocol()
  registerWebDAVMediaProtocol()
  registerPlayerIpc()
  registerWindowIpc()
  registerLyricsIpc()
  registerUpdateIpc()
  registerSystemIpc()
  setupAutoUpdater()
  console.log(`[Boot] ipc registered ${Date.now() - bootStart}ms`)
  // 启动后自动检查更新（仅安装版；延迟避免影响启动）
  if (app.isPackaged) {
    setTimeout(() => {
      autoUpdater.checkForUpdates().catch(() => {})
    }, 5000)
  }
  createWindow()
  console.log(`[Boot] createWindow ${Date.now() - bootStart}ms`)
  createTray()
  registerGlobalShortcuts()
  setupFolderWatchers()
  app.on('activate', () => {
    // macOS 点击 Dock 图标：没有主窗口则重建，被隐藏/最小化则恢复
    const win = getMainWindow()
    if (!win) {
      createWindow()
      return
    }
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  })
})

app.on('before-quit', () => {
  isQuitting = true
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
  closeFolderWatchers()
  // 数据库在真正退出前关闭（不能在 window-all-closed 关：
  // macOS 关窗不退出，activate 重建窗口时数据库已关会导致查询失败）
  closeDatabase()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
