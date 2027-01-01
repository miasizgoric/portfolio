import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { rooms, PLAYER_START, EYE_HEIGHT } from '@/data/rooms'
import { resolveMove, isInBounds, findRoomAt, groundHeightAt } from '@/lib/collision'
import { dropTurn, takeTurn } from '@/lib/deviceTilt'
import { takeHandInput } from '@/lib/handControl'
import { DEBUG } from '@/lib/diagnostics'
import { BASE_R as STICK_RADIUS } from '@/lib/stickPose'
import { useGalleryStore } from '@/store/useGalleryStore'

const START_POSITION = new THREE.Vector3(...PLAYER_START)
const MOVE_SPEED = 3.4
const FLY_SPEED = 7
const FLY_LIFT = 5.5
const FLY_CLEARANCE = 0.6
const GRAVITY = 24
const MAX_FALL_SPEED = 30
const FALL_DROP = 0.45

const LOOK_SENSITIVITY = 0.0028
const EDGE_ZONE = 0.16
const EDGE_TURN_SPEED = 1.5
const PITCH_LIMIT = 1.1
const KEY_TURN_SPEED = 1.6
const LOOK_DAMPING = 9
const DOUBLE_TAP_MS = 320
const TOUCH_LOOK_SENSITIVITY = 0.0042

interface Keys {
  forward: boolean
  back: boolean
  left: boolean
  right: boolean
  turnLeft: boolean
  turnRight: boolean
  up: boolean
  down: boolean
}

const NO_KEYS: Keys = {
  forward: false,
  back: false,
  left: false,
  right: false,
  turnLeft: false,
  turnRight: false,
  up: false,
  down: false,
}

function setKey(keys: Keys, e: KeyboardEvent, value: boolean): boolean {
  switch (e.code || e.key) {
    case 'KeyW':
    case 'ArrowUp':
    case 'w':
    case 'W':
      keys.forward = value
      return true
    case 'KeyS':
    case 'ArrowDown':
    case 's':
    case 'S':
      keys.back = value
      return true
    case 'KeyA':
    case 'a':
    case 'A':
      keys.left = value
      return true
    case 'KeyD':
    case 'd':
    case 'D':
      keys.right = value
      return true
    case 'ArrowLeft':
      keys.turnLeft = value
      return true
    case 'ArrowRight':
      keys.turnRight = value
      return true
    case 'KeyQ':
    case 'q':
    case 'Q':
      keys.turnLeft = value
      return false
    case 'KeyE':
    case 'e':
    case 'E':
      keys.turnRight = value
      return false
    case 'Space':
    case ' ':
      keys.up = value
      return false
    case 'ShiftLeft':
    case 'ShiftRight':
    case 'Shift':
      keys.down = value
      return false
  }
  return false
}

export function CameraRig() {
  const { camera, gl } = useThree()
  const keys = useRef<Keys>({ ...NO_KEYS })
  const cursor = useRef({ x: 0, y: 0, inside: false })
  const target = useRef({ yaw: 0, pitch: 0 })
  const look = useRef({ yaw: 0, pitch: 0 })
  const stick = useRef({ x: 0, y: 0 })
  const lastSpace = useRef(0)
  const fallSpeed = useRef(0)
  // true from take-off until the visitor has risen to standing height after landing
  const landing = useRef(false)

  useEffect(() => {
    if (!DEBUG) return
    // Lets a test drive the camera to a spot without walking there.
    ;(window as unknown as { __cam: unknown }).__cam = (x: number, y: number, z: number, yaw: number, pitch: number) => {
      useGalleryStore.setState({ flying: true })
      camera.position.set(x, y, z)
      target.current.yaw = look.current.yaw = yaw
      target.current.pitch = look.current.pitch = pitch
    }
  }, [camera])

  useEffect(() => {
    camera.rotation.order = 'YXZ'
    camera.position.copy(START_POSITION)
    camera.rotation.set(0, 0, 0)
  }, [camera])

  useEffect(() => {
    const el = gl.domElement

    // Touch: the left half of the screen is a floating move stick, the right half drags to look.
    const touches = new Map<number, { role: 'move' | 'look'; x: number; y: number }>()
    const updateStick = (id: number, x: number, y: number) => {
      const t = touches.get(id)
      if (!t) return
      const rawX = x - t.x
      const rawY = y - t.y
      const len = Math.hypot(rawX, rawY)
      const k = len > STICK_RADIUS ? STICK_RADIUS / len : 1
      const dx = rawX * k
      const dy = rawY * k
      stick.current.x = dx / STICK_RADIUS
      stick.current.y = dy / STICK_RADIUS
      useGalleryStore.getState().setStick({ ox: t.x, oy: t.y, dx, dy })
    }
    const handleDown = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return
      const role = e.clientX < window.innerWidth / 2 ? 'move' : 'look'
      touches.set(e.pointerId, { role, x: e.clientX, y: e.clientY })
      el.setPointerCapture(e.pointerId)
      useGalleryStore.getState().setHasMoved()
      if (role === 'move') updateStick(e.pointerId, e.clientX, e.clientY)
    }
    const handleTouchMove = (e: PointerEvent) => {
      const t = touches.get(e.pointerId)
      if (!t) return
      if (t.role === 'move') {
        updateStick(e.pointerId, e.clientX, e.clientY)
      } else {
        target.current.yaw -= (e.clientX - t.x) * TOUCH_LOOK_SENSITIVITY
        target.current.pitch = THREE.MathUtils.clamp(
          target.current.pitch - (e.clientY - t.y) * TOUCH_LOOK_SENSITIVITY,
          -PITCH_LIMIT,
          PITCH_LIMIT,
        )
        t.x = e.clientX
        t.y = e.clientY
      }
    }
    const handleUp = (e: PointerEvent) => {
      const t = touches.get(e.pointerId)
      if (!t) return
      touches.delete(e.pointerId)
      if (t.role === 'move') {
        stick.current.x = 0
        stick.current.y = 0
        useGalleryStore.getState().setStick(null)
      }
    }

    const handleMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        handleTouchMove(e)
        return
      }
      const rect = el.getBoundingClientRect()
      cursor.current.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      cursor.current.y = ((e.clientY - rect.top) / rect.height) * 2 - 1
      cursor.current.inside = true

      target.current.yaw -= (e.movementX ?? 0) * LOOK_SENSITIVITY
      target.current.pitch = THREE.MathUtils.clamp(
        target.current.pitch - (e.movementY ?? 0) * LOOK_SENSITIVITY,
        -PITCH_LIMIT,
        PITCH_LIMIT,
      )
    }
    const handleLeave = () => {
      cursor.current.inside = false
    }

    // Opening the My Work page pauses the scene; a finger or key held at that moment would otherwise still count as pressed when it comes back.
    const unsubscribe = useGalleryStore.subscribe((state, prev) => {
      if (state.paused !== prev.paused) dropTurn()
      if (!state.paused || prev.paused) return
      touches.clear()
      stick.current.x = 0
      stick.current.y = 0
      Object.assign(keys.current, NO_KEYS)
      useGalleryStore.getState().setStick(null)
    })

    el.addEventListener('pointerdown', handleDown)
    el.addEventListener('pointerup', handleUp)
    el.addEventListener('pointercancel', handleUp)
    el.addEventListener('pointermove', handleMove)
    el.addEventListener('pointerleave', handleLeave)
    return () => {
      unsubscribe()
      el.removeEventListener('pointerdown', handleDown)
      el.removeEventListener('pointerup', handleUp)
      el.removeEventListener('pointercancel', handleUp)
      el.removeEventListener('pointermove', handleMove)
      el.removeEventListener('pointerleave', handleLeave)
    }
  }, [gl])

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      // the scene is paused behind the My Work page, which scrolls with the keyboard
      if (useGalleryStore.getState().paused) return
      const isSpace = e.code === 'Space' || e.key === ' '
      if (isSpace) {
        e.preventDefault()
        if (!e.repeat) {
          const now = performance.now()
          if (now - lastSpace.current < DOUBLE_TAP_MS) useGalleryStore.getState().toggleFlying()
          lastSpace.current = now
        }
      }
      if (setKey(keys.current, e, true)) useGalleryStore.getState().setHasMoved()
    }
    const up = (e: KeyboardEvent) => setKey(keys.current, e, false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])

  useFrame((_, delta) => {
    const { turnLeft, turnRight } = keys.current

    if (cursor.current.inside) {
      const overflow = Math.abs(cursor.current.x) - (1 - EDGE_ZONE)
      if (overflow > 0) {
        const strength = Math.min(overflow / EDGE_ZONE, 1)
        target.current.yaw -= Math.sign(cursor.current.x) * strength * EDGE_TURN_SPEED * delta
      }
    }
    const phoneTurn = takeTurn()
    const hand = takeHandInput(delta)
    target.current.yaw += phoneTurn.yaw + hand.yaw
    target.current.pitch = THREE.MathUtils.clamp(target.current.pitch + phoneTurn.pitch + hand.pitch, -PITCH_LIMIT, PITCH_LIMIT)
    if (turnLeft) target.current.yaw += KEY_TURN_SPEED * delta
    if (turnRight) target.current.yaw -= KEY_TURN_SPEED * delta

    look.current.yaw = THREE.MathUtils.damp(look.current.yaw, target.current.yaw, LOOK_DAMPING, delta)
    look.current.pitch = THREE.MathUtils.damp(look.current.pitch, target.current.pitch, LOOK_DAMPING, delta)
    camera.rotation.set(look.current.pitch, look.current.yaw, 0)

    const { forward, back, left, right } = keys.current
    // an open palm takes off by itself, without the double tap of the keyboard
    if (hand.lift > 0 && !useGalleryStore.getState().flying) useGalleryStore.getState().toggleFlying()
    const isFlying = useGalleryStore.getState().flying
    const up = keys.current.up || hand.lift > 0
    const down = keys.current.down || hand.lift < 0
    if (isFlying) landing.current = true
    // A landing leaves the eye closer to the surface than it stands, so the feet are read as in flight or a roof would count as above them.
    const feetY = camera.position.y - (landing.current ? FLY_CLEARANCE : EYE_HEIGHT)

    // a finger on the stick wins over a hand in front of the camera
    const { x: stickX, y: stickY } = stick.current.x || stick.current.y ? stick.current : hand
    const stickActive = stickX !== 0 || stickY !== 0

    if (forward || back || left || right || stickActive) {
      const dir = new THREE.Vector3()
      camera.getWorldDirection(dir)
      dir.y = 0
      dir.normalize()
      const rightVec = new THREE.Vector3().crossVectors(dir, camera.up).normalize()

      const move = new THREE.Vector3()
      if (forward) move.add(dir)
      if (back) move.sub(dir)
      if (right) move.add(rightVec)
      if (left) move.sub(rightVec)
      if (stickActive) move.addScaledVector(dir, -stickY).addScaledVector(rightVec, stickX)

      if (move.lengthSq() > 0) {
        if (move.lengthSq() > 1) move.normalize()
        move.multiplyScalar((isFlying ? FLY_SPEED : MOVE_SPEED) * delta)
        if (isFlying) {
          camera.position.x += move.x
          camera.position.z += move.z
        } else {
          const [nx, nz] = resolveMove(rooms, camera.position.x, camera.position.z, move.x, move.z, feetY)
          camera.position.x = nx
          camera.position.z = nz
        }
      }
    }

    if (!isFlying && !isInBounds(rooms, camera.position.x, camera.position.z)) {
      camera.position.copy(START_POSITION)
      target.current.yaw = 0
      target.current.pitch = 0
      look.current.yaw = 0
      look.current.pitch = 0
      camera.rotation.set(0, 0, 0)
      return
    }

    // Landing on a roof or a sea stack keeps the visitor standing there instead of dropping to the terrain or the room floor underneath.
    const groundY = groundHeightAt(rooms, camera.position.x, camera.position.z, feetY)

    if (isFlying) {
      fallSpeed.current = 0
      if (up) camera.position.y += FLY_LIFT * delta
      if (down) camera.position.y -= FLY_LIFT * delta
      camera.position.y = Math.max(camera.position.y, groundY + FLY_CLEARANCE)
      // A fist held all the way down lands, but only where there is somewhere to stand.
      const grounded = camera.position.y <= groundY + FLY_CLEARANCE
      if (hand.lift < 0 && grounded && isInBounds(rooms, camera.position.x, camera.position.z)) useGalleryStore.getState().toggleFlying()
    } else {
      const standY = groundY + EYE_HEIGHT
      const step = Math.min(delta, 0.05)
      if (camera.position.y > standY + FALL_DROP) {
        fallSpeed.current = Math.min(fallSpeed.current + GRAVITY * step, MAX_FALL_SPEED)
        camera.position.y = Math.max(camera.position.y - fallSpeed.current * step, standY)
      } else {
        fallSpeed.current = 0
        camera.position.y = THREE.MathUtils.damp(camera.position.y, standY, 12, delta)
      }
      if (camera.position.y > standY - 0.05) landing.current = false
    }

    // The screens in a room only switch on once the visitor walks in.
    const room = findRoomAt(rooms, camera.position.x, camera.position.z)
    if (room && !useGalleryStore.getState().enteredRooms[room.id]) useGalleryStore.getState().enterRoom(room.id)
  })

  return null
}
