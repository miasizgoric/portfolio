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

let on = false

export const isTiltOn = () => on

// Must be called straight from a tap: iOS only shows its permission prompt in response to one.
// Resolves to null once the sensors are being read, or to the reason they cannot be.
export async function enableTilt(): Promise<string | null> {
  const refuse = (reason: string) => {
    diag.tilt = reason
    return reason
  }
  // Motion sensors are withheld from plain http pages, which includes a dev server opened by its network address.
  if (!window.isSecureContext) return refuse('needs https')
  if (typeof DeviceOrientationEvent === 'undefined') return refuse('no motion sensors')

  const events = DeviceOrientationEvent as unknown as OrientationEvents
  if (events.requestPermission) {
    const state = await events.requestPermission().catch(() => 'denied' as const)
    if (state !== 'granted') return refuse('access refused')
  }
  on = true
  diag.tilt = 'allowed, waiting for the first reading'
  window.addEventListener('deviceorientation', onOrientation)
  return null
}

export function disableTilt() {
  on = false
  window.removeEventListener('deviceorientation', onOrientation)
  last = null
  dropTurn()
  diag.tilt = 'off'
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
