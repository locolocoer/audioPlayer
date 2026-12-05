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

    const draw = (): void => {
      raf = requestAnimationFrame(draw)
      analyser.getByteFrequencyData(freqData)
      ctx.clearRect(0, 0, W, H)

      const bins = freqData.length
      for (let i = 0; i < ACCURACY; i++) {
        // 指数分箱：从左（低频）到右（高频），低频细节多、高频拉伸，避免右侧一条 1px 线
        const start = Math.floor(Math.pow(bins, i / ACCURACY))
        const end = Math.max(start + 1, Math.floor(Math.pow(bins, (i + 1) / ACCURACY)))
        let sum = 0
        let cnt = 0
        for (let j = start; j < Math.min(bins, end); j++) { sum += freqData[j]; cnt++ }
        const value = cnt > 0 ? sum / cnt : 0

        // 真实频谱：高度只由该频段能量决定，底部对齐，不做对称/包络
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
