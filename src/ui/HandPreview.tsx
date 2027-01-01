import { useEffect, useRef } from 'react'
import { handVideo, pinches } from '@/lib/handControl'
import { useGalleryStore } from '@/store/useGalleryStore'

// The mirrored camera picture in the corner, so the visitor can see where their hands are and whether a pinch has registered.
export function HandPreview() {
  const visible = useGalleryStore((s) => s.hands && !s.paused)
  const frame = useRef<HTMLDivElement>(null)
  const move = useRef<HTMLSpanElement>(null)
  const look = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!visible) return
    handVideo.className = 'block w-full -scale-x-100'
    frame.current?.prepend(handVideo)
    // a video taken out of the page is paused by the browser
    void handVideo.play()
    let raf = 0
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const held = pinches()
      const aspect = handVideo.videoWidth / handVideo.videoHeight
      for (const [dot, point] of [[move.current, held.move], [look.current, held.look]] as const) {
        if (!dot) continue
        dot.style.display = point ? 'block' : 'none'
        if (!point) continue
        dot.style.left = `${(point.x / aspect) * 100}%`
        dot.style.top = `${point.y * 100}%`
      }
    }
    draw()
    return () => {
      cancelAnimationFrame(raf)
      handVideo.remove()
    }
  }, [visible])

  if (!visible) return null

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-30 w-56 font-mono text-[10px] lowercase tracking-[0.2em] text-white/70">
      <div ref={frame} className="relative overflow-hidden rounded-xl border border-white/20 bg-black/40">
        <span ref={move} className="absolute z-10 hidden h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet-400" />
        <span ref={look} className="absolute z-10 hidden h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white" />
      </div>
      <p className="mt-2 flex justify-between px-1">
        <span>pinch: walk</span>
        <span>pinch: look</span>
      </p>
    </div>
  )
}
