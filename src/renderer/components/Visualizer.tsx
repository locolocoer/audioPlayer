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
    // 每根条取中心频率对应的 bin 浮点位置；低频区间窄于一个 bin 时，
    // 取整会多根条落到同一 bin 形成“阶梯”，所以用浮点位置在相邻 bin 间线性插值
    const binCenters: number[] = []
    for (let i = 0; i < ACCURACY; i++) {
      const f = F_MIN * Math.pow(ratio, (i + 0.5) / ACCURACY)
      binCenters.push((f / nyquist) * binCount)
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

      // 先取值，再做一次空间平滑：相邻频段本身能量相近 + 8 位量化，
      // 直接画会出现“平台/台阶”；滑动平均把台阶抹成连续曲线
      const values = new Float32Array(ACCURACY)
      for (let i = 0; i < ACCURACY; i++) {
        const idx = binCenters[i]
        const lo = Math.max(0, Math.min(binCount - 1, Math.floor(idx)))
        const hi = Math.max(0, Math.min(binCount - 1, Math.ceil(idx)))
        const t = idx - lo
        values[i] = freqData[lo] * (1 - t) + freqData[hi] * t
      }
      const smoothed = new Float32Array(ACCURACY)
      for (let i = 0; i < ACCURACY; i++) {
        const prev = values[Math.max(0, i - 1)]
        const next = values[Math.min(ACCURACY - 1, i + 1)]
        smoothed[i] = prev * 0.2 + values[i] * 0.6 + next * 0.2
      }

      for (let i = 0; i < ACCURACY; i++) {
        // 每根条高度只由对应频段能量决定，底部对齐
        let h = (smoothed[i] / 255) * maxHeight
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
