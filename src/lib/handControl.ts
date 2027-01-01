import type { Landmark, NormalizedLandmark } from '@mediapipe/tasks-vision'
import wasmLoaderPath from '../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url'
import wasmBinaryPath from '../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url'
import { diag } from '@/lib/diagnostics'
import { useGalleryStore } from '@/store/useGalleryStore'

// Webcam hand control, the desktop counterpart of the touch controls: a pinch on the left half of the picture is a floating move stick, a pinch on the right half drags to look.
// An open palm flies up and a fist comes down; any other hand that is not pinching does nothing.
// The picture never leaves the computer: the library and the model are served by the site itself.
// The version is pinned to 0.10.17, as later ones report usage to Google.

// thumb tip to index tip, as a share of the palm length; two thresholds so a pinch does not flicker on the edge
const PINCH_ON = 0.35
const PINCH_OFF = 0.5
// how far a pinch may jump between two frames and still be the same hand
const SAME_HAND = 0.25
// distances are in picture heights
const STICK_DEAD = 0.02
const STICK_FULL = 0.117
const LOOK_SPEED = 2.4
// A look pinch held near the side of the picture keeps turning, so the visitor can face backwards without dragging again and again.
// The shares are of the picture width; the turn to the left starts near the middle, as the right hand cannot comfortably reach the far side.
const TURN_RIGHT_FROM = 0.8
const TURN_LEFT_FROM = 0.55
const TURN_RAMP = 0.12
// how far the pinch must have travelled towards a side first, so that one begun there does not start spinning on its own
const TURN_TRAVEL = 0.05
const TURN_SPEED = 1.8
const SMOOTHING = 0.6
// a palm or fist has to be held this long, so a hand passing through the shape does not take off
const POSE_HOLD_MS = 400
// Tip to wrist over middle joint to wrist: about 0.7 in a fist and 1.4 or more in an open palm, while the loosely curled fingers of a pinch sit between 1 and 1.2 and must match neither.
const FOLDED = 0.9
const STRAIGHT = 1.25

type Role = 'move' | 'look'
interface Point {
  x: number
  y: number
}

// where each role's pinch is now, and where it began
const held: Record<Role, Point | null> = { move: null, look: null }
const anchor: Record<Role, Point> = { move: { x: 0, y: 0 }, look: { x: 0, y: 0 } }

// spin is the turning rate asked for at the edge, in radians per second
// lift is 1 to rise, -1 to come down
const input = { x: 0, y: 0, yaw: 0, pitch: 0, spin: 0, lift: 0 }
const taken = { x: 0, y: 0, yaw: 0, pitch: 0, lift: 0 }
let pose = { lift: 0, since: 0 }

export const handVideo = document.createElement('video')
handVideo.muted = true
handVideo.playsInline = true

let detector: Promise<Worker> | null = null
let raf = 0
let lastVideoTime = -1
// one frame at a time: the next is only sent once the last has come back
let busy = false
let starting: Promise<string | null> | null = null

export const pinches = () => held

function startDetector(): Promise<Worker> {
  return new Promise((resolve, reject) => {
    const worker = new Worker('/mediapipe/hand-worker.js')
    const fail = (reason: unknown) => {
      worker.terminate()
      reject(reason)
    }
    worker.onerror = fail
    worker.onmessage = ({ data }) => {
      if (data.error) return fail(data.error)
      if (data.ready) return resolve(worker)
      busy = false
      // a result can still arrive after the switch was turned off or My Work was opened
      if (!handVideo.srcObject || useGalleryStore.getState().paused) return
      applyHands(data.landmarks, data.worldLandmarks, handVideo.videoWidth / handVideo.videoHeight)
      diag.hands = `${data.landmarks.length} seen, ${data.ms.toFixed(0)} ms per frame, lift ${input.lift}`
    }
    worker.postMessage({ wasm: { wasmLoaderPath, wasmBinaryPath } })
  })
}

function release() {
  held.move = held.look = null
  input.x = input.y = input.yaw = input.pitch = input.spin = input.lift = 0
  pose = { lift: 0, since: 0 }
}

// Read from the metric 3d points, as a finger aimed at the camera looks folded in the flat picture.
// The thumb is out when its tip is farther from the base of the little finger than its last joint.
function shapeOf(points: Landmark[]): 'palm' | 'fist' | null {
  const distance = (a: number, b: number) =>
    Math.hypot(points[a].x - points[b].x, points[a].y - points[b].y, points[a].z - points[b].z)
  const reach = [8, 12, 16, 20].map((tip) => distance(0, tip) / (distance(0, tip - 2) || 1))
  if (reach.every((r) => r < FOLDED)) return 'fist'
  return reach.every((r) => r > STRAIGHT) && distance(4, 17) > distance(3, 17) * 1.05 ? 'palm' : null
}

// The picture is mirrored, so that moving a hand to the right moves it right on screen.
function readHand(points: NormalizedLandmark[], aspect: number) {
  const distance = (a: number, b: number) =>
    Math.hypot((points[a].x - points[b].x) * aspect, points[a].y - points[b].y)
  return {
    x: (1 - (points[4].x + points[8].x) / 2) * aspect,
    y: (points[4].y + points[8].y) / 2,
    gap: distance(4, 8) / (distance(0, 9) || 1),
  }
}

function applyLift(shapes: ReturnType<typeof shapeOf>[]) {
  // a palm and a fist at once cancel each other
  const wanted = Number(shapes.includes('palm')) - Number(shapes.includes('fist'))
  const now = performance.now()
  if (wanted !== pose.lift) pose = { lift: wanted, since: now }
  input.lift = now - pose.since >= POSE_HOLD_MS ? wanted : 0
  if (input.lift) useGalleryStore.getState().setHasMoved()
}

function applyHands(hands: NormalizedLandmark[][], world: Landmark[][], aspect: number) {
  const seen = hands.map((points, i) => {
    const hand = readHand(points, aspect)
    const shape = shapeOf(world[i])
    // thumb and finger together with the others straight is a pinch, not a palm
    return { hand, shape: shape === 'palm' && hand.gap < PINCH_OFF ? null : shape }
  })
  applyLift(seen.map(({ shape }) => shape))
  // a fist brings thumb and finger together too, and must not count as a pinch
  const free = seen.filter(({ shape }) => shape !== 'fist').map(({ hand }) => hand)

  for (const role of ['move', 'look'] as const) {
    const last = held[role]
    if (!last) continue
    const off = (h: Point) => Math.hypot(h.x - last.x, h.y - last.y)
    const nearest = free.reduce((best, h, i) => (best < 0 || off(h) < off(free[best]) ? i : best), -1)
    const hand = free[nearest]
    if (!hand || off(hand) > SAME_HAND || hand.gap > PINCH_OFF) {
      held[role] = null
      continue
    }
    free.splice(nearest, 1)
    const next = { x: last.x + (hand.x - last.x) * SMOOTHING, y: last.y + (hand.y - last.y) * SMOOTHING }
    if (role === 'look') {
      input.yaw -= (next.x - last.x) * LOOK_SPEED
      input.pitch -= (next.y - last.y) * LOOK_SPEED
    }
    held[role] = next
  }

  for (const hand of free) {
    if (hand.gap > PINCH_ON) continue
    const role: Role = hand.x < aspect / 2 ? 'move' : 'look'
    if (held[role]) continue
    held[role] = { x: hand.x, y: hand.y }
    anchor[role] = { x: hand.x, y: hand.y }
    useGalleryStore.getState().setHasMoved()
  }

  input.x = input.y = 0
  if (held.move) {
    const dx = held.move.x - anchor.move.x
    const dy = held.move.y - anchor.move.y
    const length = Math.hypot(dx, dy)
    if (length > STICK_DEAD) {
      const push = Math.min((length - STICK_DEAD) / (STICK_FULL - STICK_DEAD), 1)
      input.x = (dx / length) * push
      input.y = (dy / length) * push
    }
  }

  input.spin = 0
  if (held.look) {
    const across = held.look.x / aspect
    const travel = (held.look.x - anchor.look.x) / aspect
    const depth = (past: number) => Math.min(Math.max(past / TURN_RAMP, 0), 1)
    if (travel > TURN_TRAVEL) input.spin = -TURN_SPEED * depth(across - TURN_RIGHT_FROM)
    else if (travel < -TURN_TRAVEL) input.spin = TURN_SPEED * depth(TURN_LEFT_FROM - across)
  }
}

function watch(worker: Worker) {
  raf = requestAnimationFrame(() => watch(worker))
  // nothing to steer while the scene is paused behind the My Work page
  if (useGalleryStore.getState().paused) return release()
  if (busy || handVideo.currentTime === lastVideoTime || !handVideo.videoWidth) return
  lastVideoTime = handVideo.currentTime
  busy = true
  createImageBitmap(handVideo).then(
    (frame) => worker.postMessage({ frame }, [frame]),
    () => {
      busy = false
    },
  )
}

// Resolves to null once the camera is being read, or to the reason it cannot be.
// The switch can be pressed again after leaving My Work mid-start, and a second camera stream would never be stopped.
export function enableHands(): Promise<string | null> {
  starting ??= startHands().finally(() => {
    starting = null
  })
  return starting
}

async function startHands(): Promise<string | null> {
  let stream: MediaStream | undefined
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' } })
  } catch {
    return (diag.hands = 'no camera access')
  }
  try {
    handVideo.srcObject = stream
    await handVideo.play()
    detector ??= startDetector()
    watch(await detector)
  } catch (error) {
    console.error(error)
    detector = null
    stream.getTracks().forEach((track) => track.stop())
    return (diag.hands = 'could not start')
  }
  useGalleryStore.getState().setHands(true)
  return null
}

export function disableHands() {
  cancelAnimationFrame(raf)
  ;(handVideo.srcObject as MediaStream | null)?.getTracks().forEach((track) => track.stop())
  handVideo.srcObject = null
  release()
  useGalleryStore.getState().setHands(false)
  diag.hands = 'off'
}

// The move stick as it stands now, and how far the look pinch has turned the view over this frame, in radians.
export function takeHandInput(delta: number) {
  Object.assign(taken, input)
  taken.yaw += input.spin * delta
  input.yaw = input.pitch = 0
  return taken
}
