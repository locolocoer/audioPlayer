import { useEffect, useMemo, useRef } from 'react'
import { usePlayerStore } from '../stores/playerStore'
import { activeLyricIndex } from '../utils/lrc'

interface LyricLine {
  time: number
  text: string
}

interface LyricsViewProps {
  lyrics: LyricLine[]
  translateOn: boolean
  translatedLines: string[] | null
  fontSize: number
  align: 'left' | 'center' | 'right'
}

/**
 * 歌词显示区。
 * 单独订阅 currentTime，播放时间更新（约每 250ms）时只重渲染歌词本身，
 * 不再带动整个播放页（封面/标题/按钮/均衡器）一起重渲染。
 */
export default function LyricsView({
  lyrics,
  translateOn,
  translatedLines,
  fontSize,
  align
}: LyricsViewProps): JSX.Element {
  const currentTime = usePlayerStore((s) => s.currentTime)
  const activeIndex = useMemo(() => activeLyricIndex(lyrics, currentTime), [lyrics, currentTime])
  const lyricsRef = useRef<HTMLDivElement>(null)

  const lines = useMemo(() => lyrics.map((line, idx) => (
    <div key={idx} data-idx={idx} className={`lyrics-line${activeIndex === idx ? ' active' : ''}`}>
      <span>{line.text}</span>
      {translateOn && translatedLines && translatedLines[idx] && (
        <span className="lyrics-trans">{translatedLines[idx]}</span>
      )}
    </div>
  )), [lyrics, activeIndex, translateOn, translatedLines])

  useEffect(() => {
    if (activeIndex < 0) return
    const el = lyricsRef.current?.querySelector(`[data-idx="${activeIndex}"]`) as HTMLElement | null
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [activeIndex])

  return (
    <div className="lyrics-container" ref={lyricsRef} style={{ fontSize, textAlign: align }}>
      <div className="lyrics-spacer" />
      {lines}
      <div className="lyrics-spacer" />
    </div>
  )
}
