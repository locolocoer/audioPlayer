import { useEffect, useRef } from 'react'
import { useAudioGraphStore } from '../stores/audioGraphStore'
import { useThemeStore, lightenHex, darkenHex } from '../stores/themeStore'
import { useSkinStore } from '../stores/skinStore'

// 与 vudio.js 默认参数对齐
const ACCURACY = 128
const MIN_HEIGHT = 1
const SPACING = 1

export default function Visualizer(): JSX.Element | null {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const analyser = useAudioGraphStore((s) => s.analyser)
  const skin = useSkinStore((s) => s.skin)
  const theme = useThemeStore((s) => s.theme)
  const accent = useThemeStore((s) => s.accent)
  const colorsRef = useRef({ bright: '#ff8aa0', dark: '#8f2038' })

  // 跟随当前皮肤/主题的强调色，动态更新渐变
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const base = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#e94560'
      colorsRef.current = {
        bright: lightenHex(base, 0.35),
        dark: darkenHex(base, 0.55)
      }
    })
    return () => cancelAnimationFrame(id)
  }, [skin, theme, accent])

  useEffect(() => {
    if (!analyser) return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let raf = 0
    const freqData = new Uint8Array(analyser.frequencyBinCount)
    const W = canvas.width
    const H = canvas.height
    const maxHeight = H - 6
    const barW = (W - ACCURACY * SPACING) / ACCURACY

    // 对数频率分箱（50Hz~16kHz）：线性映射会把 >11kHz 挤到右半屏，而音乐在那里几乎没有能量，
    // 导致右半边永远不动；对数分箱让低频/中频/高频各占可见份额（参考 web audio visualizer 通用做法）
    const sampleRate = analyser.context.sampleRate
    const nyquist = sampleRate / 2
    const binCount = analyser.frequencyBinCount
    const F_MIN = 50
    const F_MAX = 16000
    const ratio = F_MAX / F_MIN
    const binRanges: Array<[number, number]> = []
    for (let i = 0; i < ACCURACY; i++) {
      const f0 = F_MIN * Math.pow(ratio, i / ACCURACY)
      const f1 = F_MIN * Math.pow(ratio, (i + 1) / ACCURACY)
      const b0 = Math.max(0, Math.min(binCount - 1, Math.floor((f0 / nyquist) * binCount)))
      const b1 = Math.max(b0 + 1, Math.min(binCount, Math.floor((f1 / nyquist) * binCount)))
      binRanges.push([b0, b1])
    }

    // 约 30fps 重绘：频谱不需要 60fps，省 CPU 也避免视觉抖动
    const FRAME_MS = 33
    let lastDraw = 0

    const draw = (): void => {
      raf = requestAnimationFrame(draw)
      const now = performance.now()
      if (now - lastDraw < FRAME_MS) return
      lastDraw = now

      analyser.getByteFrequencyData(freqData)
      ctx.clearRect(0, 0, W, H)

      for (let i = 0; i < ACCURACY; i++) {
        const [b0, b1] = binRanges[i]
        let sum = 0
        for (let j = b0; j < b1; j++) sum += freqData[j]
        const value = sum / Math.max(1, b1 - b0)

        // 每根条高度只由对应频段能量决定，底部对齐
        let h = (value / 255) * maxHeight
        h = h < MIN_HEIGHT ? MIN_HEIGHT : h

        const left = i * (barW + SPACING)
        const top = H - h

        const grad = ctx.createLinearGradient(left, top, left, H)
        grad.addColorStop(0, colorsRef.current.bright)
        grad.addColorStop(1, colorsRef.current.dark)
        ctx.fillStyle = grad

        ctx.fillRect(left, top, barW, h)
      }
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [analyser])

  if (!analyser) return null
  return <canvas ref={canvasRef} className="visualizer" width={360} height={72} />
}
