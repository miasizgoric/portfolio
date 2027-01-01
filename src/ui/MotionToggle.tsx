import { useState } from 'react'
import { disableTilt, enableTilt, isTiltOn } from '@/lib/deviceTilt'
import { GLASS_BLUR, NIGHT_GLASS } from './glass'

// Touch devices look around by tilting; desktop gets the same switch for hand control, which is still to be built.
const TOUCH = window.matchMedia('(pointer: coarse)').matches

// A liquid glass switch for motion control, in the corner opposite the back button.
// The page behind it is black, so it always wears the night glass.
export function MotionToggle() {
  const [on, setOn] = useState(isTiltOn)
  const [problem, setProblem] = useState<string | null>(null)

  const toggle = async () => {
    if (on) {
      disableTilt()
      setOn(false)
      return
    }
    const reason = await enableTilt()
    setProblem(reason)
    setOn(reason === null)
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={!TOUCH}
      onClick={toggle}
      className="absolute right-8 top-[calc(env(safe-area-inset-top,0px)+1.5rem)] z-50 flex items-center gap-3 py-1 font-mono text-[11px] lowercase tracking-[0.3em] text-white/45 enabled:cursor-pointer aria-checked:text-white/80 disabled:text-white/30"
    >
      <span aria-live="polite">{TOUCH ? (problem ?? 'tilt') : 'hands · soon'}</span>
      <span
        aria-hidden
        className="relative h-7 w-12 rounded-full"
        style={{ background: NIGHT_GLASS.fill, backdropFilter: GLASS_BLUR, WebkitBackdropFilter: GLASS_BLUR }}
      >
        <span className="glass-ring absolute inset-0 rounded-full" style={{ background: NIGHT_GLASS.rim }} />
        <span
          className={`absolute left-[3px] top-[3px] h-[22px] w-[22px] rounded-full transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${on ? 'translate-x-5' : ''}`}
          style={{ background: NIGHT_GLASS.bead, boxShadow: NIGHT_GLASS.beadDepth, opacity: TOUCH ? 1 : 0.4 }}
        />
      </span>
    </button>
  )
}
