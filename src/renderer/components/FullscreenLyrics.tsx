import { useMemo } from 'react'
import { usePlayerStore } from '../stores/playerStore'
import { activeLyricIndex } from '../utils/lrc'
import { useT } from '../i18n'
import type { MusicFile } from '../../main/types'

interface LyricLine {
  time: number
  text: string
}

interface FullscreenLyricsProps {
  lyrics: LyricLine[]
  translateOn: boolean
  translatedLines: string[] | null
  coverUrl: string
  track: MusicFile
  onExit: () => void
}

/**
 * 全屏歌词覆盖层：自己订阅 currentTime 计算当前行与逐字高亮，
 * 避免播放页父组件随 currentTime 每 250ms 重渲染。
 */
export default function FullscreenLyrics({
  lyrics,
  translateOn,
  translatedLines,
  coverUrl,
  track,
  onExit
}: FullscreenLyricsProps): JSX.Element {
  const t = useT()
  const currentTime = usePlayerStore((s) => s.currentTime)
  const activeIndex = useMemo(() => activeLyricIndex(lyrics, currentTime), [lyrics, currentTime])
  const litCount = useMemo(() => {
    if (activeIndex < 0) return 0
    const start = lyrics[activeIndex].time
    const next = activeIndex + 1 < lyrics.length ? lyrics[activeIndex + 1].time : start + 5000
    const span = Math.max(0.1, next - start)
    return Math.floor(Math.max(0, Math.min(1, (currentTime - start) / span)) * Array.from(lyrics[activeIndex].text).length)
  }, [lyrics, activeIndex, currentTime])

  return (
    <div className="fullscreen-lyrics" onClick={onExit}>
      {coverUrl && <img className="fsl-bg" src={coverUrl} alt="" />}
      <div className="fsl-overlay" />
      <div className="fsl-content">
        <div className="fsl-track">
          <span className="fsl-title">{track.title || track.filename}</span>
          {track.artist && <span className="fsl-artist">{track.artist}</span>}
        </div>
        {lyrics.length > 0 ? (
          <div className="fsl-body">
            <div className="fsl-prev">{activeIndex > 0 ? lyrics[activeIndex - 1].text : ''}</div>
            <div className="fsl-current">
              {Array.from(lyrics[Math.max(0, activeIndex)].text).map((ch, i) => (
                <span key={i} className={i < litCount ? 'fsl-lit' : ''}>{ch === ' ' ? '\u00A0' : ch}</span>
              ))}
            </div>
            {translateOn && translatedLines?.[Math.max(0, activeIndex)] && (
              <div className="fsl-trans">{translatedLines[Math.max(0, activeIndex)]}</div>
            )}
            <div className="fsl-next">{activeIndex + 1 < lyrics.length ? lyrics[activeIndex + 1].text : ''}</div>
          </div>
        ) : (
          <div className="fsl-empty">{t('lyrics.none')}</div>
        )}
        <div className="fsl-hint">{t('playerPage.fullscreenHint')}</div>
      </div>
    </div>
  )
}
