import { useState } from 'react'
import { disableTilt, enableTilt, isTiltOn } from '@/lib/deviceTilt'
import { disableHands, enableHands } from '@/lib/handControl'
import { useGalleryStore } from '@/store/useGalleryStore'
import { GLASS_BLUR, NIGHT_GLASS } from './glass'

// Touch devices look around by tilting, desktops are steered by hand in front of the webcam.
const TOUCH = window.matchMedia('(pointer: coarse)').matches

// A liquid glass switch for motion control.
// The page behind it is black, so it always wears the night glass.
export function MotionToggle() {
  const hands = useGalleryStore((s) => s.hands)
  const [tilt, setTilt] = useState(isTiltOn)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const on = TOUCH ? tilt : hands

  const toggle = async () => {
    if (on) {
      if (TOUCH) {
        disableTilt()
        setTilt(false)
      } else disableHands()
      return
    }
    setBusy(true)
    const reason = await (TOUCH ? enableTilt() : enableHands())
    setBusy(false)
    setProblem(reason)
    if (TOUCH) setTilt(reason === null)
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={busy}
      onClick={toggle}
      className="flex cursor-pointer items-center gap-3 py-1 font-mono text-[11px] lowercase tracking-[0.3em] text-white/45 aria-checked:text-white/80 disabled:cursor-progress"
    >
      <span aria-live="polite">{busy ? 'starting…' : (problem ?? (TOUCH ? 'tilt' : 'hands'))}</span>
      <span
        aria-hidden
        className="relative h-7 w-12 rounded-full"
        style={{ background: NIGHT_GLASS.fill, backdropFilter: GLASS_BLUR, WebkitBackdropFilter: GLASS_BLUR }}
      >
        <span className="glass-ring absolute inset-0 rounded-full" style={{ background: NIGHT_GLASS.rim }} />
        <span
          className={`absolute left-[3px] top-[3px] h-[22px] w-[22px] rounded-full transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${on ? 'translate-x-5' : ''}`}
          style={{ background: NIGHT_GLASS.bead, boxShadow: NIGHT_GLASS.beadDepth }}
        />
      </span>
    </button>
  )
}
