import * as THREE from 'three'
import { diag } from '@/lib/diagnostics'

// Turning the phone turns the view one to one, the touch counterpart of moving the mouse over the scene on a desktop.
// Only the change between two readings is used, never the absolute heading, so the way the phone is held when the page opens does not matter, and dragging to look keeps working alongside it.

// Held flat, the back of the phone points at the floor and its heading is meaningless, so the yaw is left alone until it is steeper than this.
const MIN_HEADING = 0.35
// A jump this large in one reading is a tab coming back from the background, not a movement.
const MAX_STEP = THREE.MathUtils.degToRad(40)

interface OrientationEvents {
  requestPermission?: () => Promise<'granted' | 'denied'>
}

const rad = THREE.MathUtils.degToRad
const euler = new THREE.Euler()
const facing = new THREE.Vector3()

const turn = { yaw: 0, pitch: 0 }
const taken = { yaw: 0, pitch: 0 }
let last: { yaw: number | null; pitch: number } | null = null

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

function onOrientation(e: DeviceOrientationEvent) {
  // desktop browsers fire one event with every angle null
  if (e.alpha === null || e.beta === null || e.gamma === null) {
    diag.tilt = 'the sensor reports no angles'
    return
  }
  // where the back of the phone points, in a Y-up world; independent of how the screen is rotated
  euler.set(rad(e.beta), rad(e.alpha), -rad(e.gamma), 'YXZ')
  facing.set(0, -1, 0).applyEuler(euler)
  const level = Math.hypot(facing.x, facing.z)
  const now = {
    yaw: level > MIN_HEADING ? Math.atan2(-facing.x, -facing.z) : null,
    pitch: Math.atan2(facing.y, level),
  }
  if (last) {
    const dPitch = now.pitch - last.pitch
    const dYaw = now.yaw !== null && last.yaw !== null ? wrap(now.yaw - last.yaw) : 0
    if (Math.abs(dPitch) < MAX_STEP && Math.abs(dYaw) < MAX_STEP) {
      turn.pitch += dPitch
      turn.yaw += dYaw
    }
  }
  last = now
  diag.tilt = 'live'
}

// Starts listening and returns the way back out.
// iOS only hands out motion data after a tap, so there the permission is asked from the end of the first touch.
export function startDeviceTilt(): () => void {
  // Motion sensors are withheld from plain http pages, which includes a dev server opened by its network address: the event class is missing there, and nothing arrives with or without a prompt.
  if (!window.isSecureContext) {
    diag.tilt = 'blocked: the page is not on https'
    return () => {}
  }
  if (typeof DeviceOrientationEvent === 'undefined') {
    diag.tilt = 'this browser has no motion sensors'
    return () => {}
  }

  const events = DeviceOrientationEvent as unknown as OrientationEvents
  let asking = false
  const listen = () => {
    diag.tilt = 'allowed, waiting for the first reading'
    window.addEventListener('deviceorientation', onOrientation)
  }
  const ask = () => {
    if (asking || !events.requestPermission) return
    asking = true
    diag.tilt = 'asking for permission'
    events
      .requestPermission()
      .then(
        (state) => {
          window.removeEventListener('touchend', ask)
          if (state === 'granted') listen()
          else diag.tilt = 'permission refused'
        },
        // refused outside a gesture: stay armed for the next tap
        () => {
          diag.tilt = 'permission needs a tap, waiting for the next one'
        },
      )
      .finally(() => {
        asking = false
      })
  }

  if (events.requestPermission) {
    diag.tilt = 'waiting for a tap to ask for permission'
    window.addEventListener('touchend', ask)
  } else listen()

  return () => {
    window.removeEventListener('touchend', ask)
    window.removeEventListener('deviceorientation', onOrientation)
    last = null
    dropTurn()
    diag.tilt = 'off'
  }
}

// How far the phone has turned since the last call, in radians, for the camera to add to where it looks.
export function takeTurn(): { yaw: number; pitch: number } {
  taken.yaw = turn.yaw
  taken.pitch = turn.pitch
  turn.yaw = 0
  turn.pitch = 0
  return taken
}

// Readings keep arriving while the scene is paused behind the My Work page, and must not all land on its first frame back.
export function dropTurn() {
  turn.yaw = 0
  turn.pitch = 0
}
