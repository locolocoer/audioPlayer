import { useEffect, useRef } from 'react'
import { useAudioGraphStore } from '../stores/audioGraphStore'
import { useThemeStore, lightenHex, darkenHex } from '../stores/themeStore'
import { useSkinStore } from '../stores/skinStore'

// 条数（主流可视化多在 32~64 之间，128 太碎）
const ACCURACY = 64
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

    // 对数频率分箱：下限固定 50Hz，上限自适应（见 draw 中的自适应逻辑）。
    // 固定 50Hz~16kHz 时，高频能量弱的歌右侧全程不动、低频又分不到多少条；
    // 按当前音频的有效上限收窄范围，能让各频段都有变化、低频解析更细。
    const sampleRate = analyser.context.sampleRate
    const nyquist = sampleRate / 2
    const binCount = analyser.frequencyBinCount
    const F_MIN = 50
    const F_MAX_LIMIT = 16000
    const ENERGY_THRESHOLD = 40 // 0~255，判断某个频段“有没有能量”
    let adaptiveMax = F_MAX_LIMIT // 当前显示上限（平滑跟随）
    const binCenters = new Float64Array(ACCURACY)

    // 每根条取中心频率对应的 bin 浮点位置；低频区间窄于一个 bin 时，
    // 取整会多根条落到同一 bin 形成“阶梯”，所以用浮点位置在相邻 bin 间线性插值
    const computeBinCenters = (fMax: number): void => {
      const ratio = fMax / F_MIN
      for (let i = 0; i < ACCURACY; i++) {
        const f = F_MIN * Math.pow(ratio, (i + 0.5) / ACCURACY)
        binCenters[i] = (f / nyquist) * binCount
      }
    }
    computeBinCenters(F_MAX_LIMIT)

    // 约 30fps 重绘：频谱不需要 60fps，省 CPU 也避免视觉抖动
    const FRAME_MS = 33
    let lastDraw = 0
    // 全局滚动峰值（归一化用）+ 每段峰值保持线（falling peaks，主流频谱分析器标志性效果）
    let peak = 90
    const peakHold = new Float32Array(ACCURACY)
    const PEAK_DECAY = 0.7 // 峰值线每帧下落像素

    const draw = (): void => {
      raf = requestAnimationFrame(draw)
      const now = performance.now()
      if (now - lastDraw < FRAME_MS) return
      lastDraw = now

      analyser.getByteFrequencyData(freqData)
      ctx.clearRect(0, 0, W, H)

      // —— 自适应频率上限：从高频往低频找第一个有能量的频段，
      // 显示范围收到它的 1.25 倍，并平滑跟随（避免范围来回跳）
      let upperBin = 0
      for (let b = binCount - 1; b >= 0; b--) {
        if (freqData[b] > ENERGY_THRESHOLD) { upperBin = b; break }
      }
      const upperFreq = Math.max(1000, (upperBin / binCount) * nyquist)
      const targetMax = Math.min(F_MAX_LIMIT, Math.max(2000, upperFreq * 1.25))
      adaptiveMax = adaptiveMax * 0.97 + targetMax * 0.03
      computeBinCenters(adaptiveMax)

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

      // 直白频谱（straight spectrum）：全局峰值归一化，忠实保留频段能量形状
      let frameMax = 0
      for (let i = 0; i < ACCURACY; i++) frameMax = Math.max(frameMax, smoothed[i])
      peak = Math.max(frameMax * 1.15, 90, peak * 0.95)

      for (let i = 0; i < ACCURACY; i++) {
        let h = Math.min(1, smoothed[i] / peak) * maxHeight
        h = h < MIN_HEIGHT ? MIN_HEIGHT : h

        // 峰值保持：跟上涨、缓慢下落
        if (h > peakHold[i]) peakHold[i] = h
        else peakHold[i] = Math.max(0, peakHold[i] - PEAK_DECAY)

        const left = i * (barW + SPACING)
        const top = H - h

        const grad = ctx.createLinearGradient(left, top, left, H)
        grad.addColorStop(0, colorsRef.current.bright)
        grad.addColorStop(1, colorsRef.current.dark)
        ctx.fillStyle = grad

        ctx.fillRect(left, top, barW, h)

        // 峰值线（亮色短线，缓慢下落）
        if (peakHold[i] > 1.5) {
          ctx.fillStyle = colorsRef.current.bright
          ctx.fillRect(left, H - peakHold[i] - 2, barW, 2)
        }
      }
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [analyser])

  if (!analyser) return null
  return <canvas ref={canvasRef} className="visualizer" width={360} height={72} />
}
