import { circleBlocked, type NavGrid } from "./nav"
import type { Agent, GameMap } from "./types"

export interface StaticCircle {
  x: number
  z: number
  r: number
  kind: "tree" | "pole" | "scooter" | "planter"
}

export interface StaticSegment {
  ax: number
  az: number
  bx: number
  bz: number
  nx: number
  nz: number
}

export interface KnockProp {
  id: string
  x: number
  z: number
  yaw: number
  r: number
  vx: number
  vz: number
  tilt: number
  tiltVel: number
  tiltDirX: number
  tiltDirZ: number
  knocked: boolean
  kind: "bollard" | "sign" | "bin"
}

export interface VehicleBody {
  id: string
  kind: "scooter" | "car"
  x: number
  z: number
  yaw: number
  speed: number
  color: number
  ownerId?: string
  vx: number
  vz: number
  omega: number
  steer: number
  wheelSpin: number
  braking: boolean
  pitch: number
  pitchVel: number
  roll: number
  rollVel: number
  bounce: number
  bounceVel: number
  tipped: number
  tipSide: number
  halfW: number
  halfL: number
  mass: number
  invMass: number
  invInertia: number
}

export interface AgentImpact {
  vx: number
  vz: number
  fall: number
  fallYaw: number
}

export interface CollisionEvent {
  x: number
  z: number
  intensity: number
  kind: "car-car" | "car-wall" | "car-prop" | "car-person" | "scrape"
}

export interface DriveInput {
  throttle: number // -1..1
  steer: number // -1..1 (+1 right, -1 left)
  brake: boolean
}

const GRID_CELL = 16

export interface PhysicsWorld {
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  segments: StaticSegment[]
  segGrid: Map<number, number[]>
  circles: StaticCircle[]
  circGrid: Map<number, number[]>
  props: KnockProp[]
  agentImpacts: Map<string, AgentImpact>
}

function cellKey(cx: number, cz: number): number {
  return ((cx + 512) << 12) ^ (cz + 512)
}

function addToGrid(grid: Map<number, number[]>, minX: number, maxX: number, minZ: number, maxZ: number, idx: number) {
  const x0 = Math.floor(minX / GRID_CELL)
  const x1 = Math.floor(maxX / GRID_CELL)
  const z0 = Math.floor(minZ / GRID_CELL)
  const z1 = Math.floor(maxZ / GRID_CELL)
  for (let cx = x0; cx <= x1; cx++) {
    for (let cz = z0; cz <= z1; cz++) {
      const k = cellKey(cx, cz)
      let arr = grid.get(k)
      if (!arr) {
        arr = []
        grid.set(k, arr)
      }
      arr.push(idx)
    }
  }
}

export function initVehiclePhysics(
  base: Pick<VehicleBody, "id" | "kind" | "x" | "z" | "yaw" | "speed" | "color" | "ownerId">,
): VehicleBody {
  const isCar = base.kind === "car"
  const halfW = isCar ? 0.94 : 0.38
  const halfL = isCar ? 2.15 : 0.92
  const mass = isCar ? 1450 : 135
  const inertia = (mass * ((halfW * 2) ** 2 + (halfL * 2) ** 2)) / 12
  return {
    ...base,
    vx: Math.sin(base.yaw) * base.speed,
    vz: Math.cos(base.yaw) * base.speed,
    omega: 0,
    steer: 0,
    wheelSpin: 0,
    braking: false,
    pitch: 0,
    pitchVel: 0,
    roll: 0,
    rollVel: 0,
    bounce: 0,
    bounceVel: 0,
    tipped: 0,
    tipSide: 1,
    halfW,
    halfL,
    mass,
    invMass: 1 / mass,
    invInertia: 1 / inertia,
  }
}

export function ensureVehiclePhysics(v: Partial<VehicleBody> & Pick<VehicleBody, "id" | "kind" | "x" | "z" | "yaw" | "speed" | "color">): VehicleBody {
  if (typeof v.invMass === "number" && v.invMass > 0 && typeof v.halfW === "number") return v as VehicleBody
  const fresh = initVehiclePhysics(v)
  Object.assign(v, fresh)
  return v as VehicleBody
}

function signedArea2(pts: [number, number][]): number {
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    a += p[0] * q[1] - q[0] * p[1]
  }
  return a
}

export function buildPhysicsWorld(
  map: Pick<GameMap, "bounds" | "buildings">,
  circles: StaticCircle[] = [],
  props: KnockProp[] = [],
): PhysicsWorld {
  const segments: StaticSegment[] = []
  const segGrid = new Map<number, number[]>()
  const circGrid = new Map<number, number[]>()

  const pushSeg = (ax: number, az: number, bx: number, bz: number, nx: number, nz: number) => {
    const idx = segments.length
    segments.push({ ax, az, bx, bz, nx, nz })
    addToGrid(segGrid, Math.min(ax, bx) - 1, Math.max(ax, bx) + 1, Math.min(az, bz) - 1, Math.max(az, bz) + 1, idx)
  }

  for (const b of map.buildings) {
    if (b.name.includes("地下街") || b.pts.length < 3) continue
    const ccw = signedArea2(b.pts) > 0
    for (let i = 0; i < b.pts.length; i++) {
      const a = b.pts[i]
      const c = b.pts[(i + 1) % b.pts.length]
      const dx = c[0] - a[0]
      const dz = c[1] - a[1]
      const len = Math.hypot(dx, dz)
      if (len < 0.25) continue
      // Outward normal for XZ polygon
      const nx = ccw ? dz / len : -dz / len
      const nz = ccw ? -dx / len : dx / len
      pushSeg(a[0], a[1], c[0], c[1], nx, nz)
    }
  }

  const m = 4
  const minX = map.bounds.minX + m
  const maxX = map.bounds.maxX - m
  const minZ = map.bounds.minZ + m
  const maxZ = map.bounds.maxZ - m
  pushSeg(minX, minZ, maxX, minZ, 0, 1)
  pushSeg(maxX, minZ, maxX, maxZ, -1, 0)
  pushSeg(maxX, maxZ, minX, maxZ, 0, -1)
  pushSeg(minX, maxZ, minX, minZ, 1, 0)

  circles.forEach((c, idx) => {
    addToGrid(circGrid, c.x - c.r - 1, c.x + c.r + 1, c.z - c.r - 1, c.z + c.r + 1, idx)
  })

  return {
    bounds: { minX, maxX, minZ, maxZ },
    segments,
    segGrid,
    circles,
    circGrid,
    props,
    agentImpacts: new Map(),
  }
}

function queryGrid(grid: Map<number, number[]>, x: number, z: number, r: number): number[] {
  const x0 = Math.floor((x - r) / GRID_CELL)
  const x1 = Math.floor((x + r) / GRID_CELL)
  const z0 = Math.floor((z - r) / GRID_CELL)
  const z1 = Math.floor((z + r) / GRID_CELL)
  const out: number[] = []
  const seen = new Set<number>()
  for (let cx = x0; cx <= x1; cx++) {
    for (let cz = z0; cz <= z1; cz++) {
      const bucket = grid.get(cellKey(cx, cz))
      if (!bucket) continue
      for (const id of bucket) {
        if (!seen.has(id)) {
          seen.add(id)
          out.push(id)
        }
      }
    }
  }
  return out
}

interface SatHit {
  nx: number
  nz: number
  depth: number
  cx: number
  cz: number
}

function obbCorners(v: VehicleBody): [number, number][] {
  const fx = Math.sin(v.yaw)
  const fz = Math.cos(v.yaw)
  const rx = fz
  const rz = -fx
  const hw = v.halfW
  const hl = v.halfL
  return [
    [v.x + fx * hl + rx * hw, v.z + fz * hl + rz * hw],
    [v.x + fx * hl - rx * hw, v.z + fz * hl - rz * hw],
    [v.x - fx * hl - rx * hw, v.z - fz * hl - rz * hw],
    [v.x - fx * hl + rx * hw, v.z - fz * hl + rz * hw],
  ]
}

export function obbVsObb(a: VehicleBody, b: VehicleBody): SatHit | null {
  const maxR = Math.hypot(a.halfW, a.halfL) + Math.hypot(b.halfW, b.halfL)
  const dx = b.x - a.x
  const dz = b.z - a.z
  if (dx * dx + dz * dz > maxR * maxR) return null

  const afx = Math.sin(a.yaw)
  const afz = Math.cos(a.yaw)
  const arx = afz
  const arz = -afx
  const bfx = Math.sin(b.yaw)
  const bfz = Math.cos(b.yaw)
  const brx = bfz
  const brz = -bfx

  const axes: [number, number][] = [
    [afx, afz],
    [arx, arz],
    [bfx, bfz],
    [brx, brz],
  ]

  let bestDepth = Infinity
  let bestNx = 1
  let bestNz = 0

  for (const [ax, az] of axes) {
    const rA = Math.abs(afx * ax + afz * az) * a.halfL + Math.abs(arx * ax + arz * az) * a.halfW
    const rB = Math.abs(bfx * ax + bfz * az) * b.halfL + Math.abs(brx * ax + brz * az) * b.halfW
    const distProj = dx * ax + dz * az
    const overlap = rA + rB - Math.abs(distProj)
    if (overlap <= 0) return null
    if (overlap < bestDepth) {
      bestDepth = overlap
      const sign = distProj < 0 ? -1 : 1
      bestNx = ax * sign
      bestNz = az * sign
    }
  }

  // Approximate contact point as midpoint between deepest penetrating corner of each body
  const cornersA = obbCorners(a)
  let bestA = cornersA[0]
  let maxA = -Infinity
  for (const c of cornersA) {
    const p = (c[0] - a.x) * bestNx + (c[1] - a.z) * bestNz
    if (p > maxA) {
      maxA = p
      bestA = c
    }
  }
  const cornersB = obbCorners(b)
  let bestB = cornersB[0]
  let minB = Infinity
  for (const c of cornersB) {
    const p = (c[0] - b.x) * bestNx + (c[1] - b.z) * bestNz
    if (p < minB) {
      minB = p
      bestB = c
    }
  }

  return {
    nx: bestNx,
    nz: bestNz,
    depth: bestDepth,
    cx: (bestA[0] + bestB[0]) * 0.5,
    cz: (bestA[1] + bestB[1]) * 0.5,
  }
}

export function circleVsObb(
  cx: number,
  cz: number,
  radius: number,
  v: VehicleBody,
): { nx: number; nz: number; depth: number; px: number; pz: number } | null {
  const fx = Math.sin(v.yaw)
  const fz = Math.cos(v.yaw)
  const rx = fz
  const rz = -fx
  const dx = cx - v.x
  const dz = cz - v.z
  const localF = dx * fx + dz * fz
  const localR = dx * rx + dz * rz
  const clampedF = Math.max(-v.halfL, Math.min(v.halfL, localF))
  const clampedR = Math.max(-v.halfW, Math.min(v.halfW, localR))
  const px = v.x + fx * clampedF + rx * clampedR
  const pz = v.z + fz * clampedF + rz * clampedR
  const ex = cx - px
  const ez = cz - pz
  const d2 = ex * ex + ez * ez
  if (d2 >= radius * radius) return null
  if (d2 > 1e-8) {
    const d = Math.sqrt(d2)
    return { nx: ex / d, nz: ez / d, depth: radius - d, px, pz }
  }
  // Circle center is inside OBB — push out along shallowest axis
  const penF = v.halfL - Math.abs(localF)
  const penR = v.halfW - Math.abs(localR)
  if (penR < penF) {
    const s = localR >= 0 ? 1 : -1
    return { nx: rx * s, nz: rz * s, depth: penR + radius, px, pz }
  }
  const s = localF >= 0 ? 1 : -1
  return { nx: fx * s, nz: fz * s, depth: penF + radius, px, pz }
}

function closestPointOnSegment(px: number, pz: number, s: StaticSegment): { x: number; z: number; t: number } {
  const dx = s.bx - s.ax
  const dz = s.bz - s.az
  const len2 = dx * dx + dz * dz || 1
  const t = Math.max(0, Math.min(1, ((px - s.ax) * dx + (pz - s.az) * dz) / len2))
  return { x: s.ax + dx * t, z: s.az + dz * t, t }
}

function applySuspensionJolt(v: VehicleBody, nx: number, nz: number, strength: number) {
  const fx = Math.sin(v.yaw)
  const fz = Math.cos(v.yaw)
  const rx = -fz
  const rz = fx
  const fwdHit = nx * fx + nz * fz
  const sideHit = nx * rx + nz * rz
  const s = Math.min(1.5, strength)
  v.pitchVel += fwdHit * s * 2.6
  v.rollVel += sideHit * s * 3.1
  v.bounceVel += s * 0.65
}

function resolveVehiclePair(a: VehicleBody, b: VehicleBody, events: CollisionEvent[]) {
  const hit = obbVsObb(a, b)
  if (!hit) return

  const invSum = a.invMass + b.invMass
  const sep = hit.depth * 1.02
  a.x -= hit.nx * sep * (a.invMass / invSum)
  a.z -= hit.nz * sep * (a.invMass / invSum)
  b.x += hit.nx * sep * (b.invMass / invSum)
  b.z += hit.nz * sep * (b.invMass / invSum)

  const rAx = hit.cx - a.x
  const rAz = hit.cz - a.z
  const rBx = hit.cx - b.x
  const rBz = hit.cz - b.z

  // 2D cross: omega x r in XZ plane where yaw increases from +Z toward +X: v_rot = (omega * r_z, -omega * r_x)
  const vAx = a.vx + a.omega * rAz
  const vAz = a.vz - a.omega * rAx
  const vBx = b.vx + b.omega * rBz
  const vBz = b.vz - b.omega * rBx

  const rvx = vBx - vAx
  const rvz = vBz - vAz
  const velAlongNormal = rvx * hit.nx + rvz * hit.nz
  if (velAlongNormal > 0) return

  const rACrossN = rAz * hit.nx - rAx * hit.nz
  const rBCrossN = rBz * hit.nx - rBx * hit.nz
  const denom = invSum + rACrossN * rACrossN * a.invInertia + rBCrossN * rBCrossN * b.invInertia
  const restitution = 0.28
  const j = (-(1 + restitution) * velAlongNormal) / denom

  const impX = j * hit.nx
  const impZ = j * hit.nz

  a.vx -= impX * a.invMass
  a.vz -= impZ * a.invMass
  a.omega -= rACrossN * j * a.invInertia

  b.vx += impX * b.invMass
  b.vz += impZ * b.invMass
  b.omega += rBCrossN * j * b.invInertia

  // Tangential friction impulse
  const tx = -hit.nz
  const tz = hit.nx
  const velTangent = rvx * tx + rvz * tz
  const rACrossT = rAz * tx - rAx * tz
  const rBCrossT = rBz * tx - rBx * tz
  const denomT = invSum + rACrossT * rACrossT * a.invInertia + rBCrossT * rBCrossT * b.invInertia
  const jt = Math.max(-j * 0.35, Math.min(j * 0.35, -velTangent / denomT))
  a.vx -= jt * tx * a.invMass
  a.vz -= jt * tz * a.invMass
  a.omega -= rACrossT * jt * a.invInertia
  b.vx += jt * tx * b.invMass
  b.vz += jt * tz * b.invMass
  b.omega += rBCrossT * jt * b.invInertia

  const impactSpeed = Math.abs(velAlongNormal)
  if (impactSpeed > 0.7) {
    const intensity = Math.min(1, impactSpeed / 12)
    applySuspensionJolt(a, -hit.nx, -hit.nz, intensity * (b.mass / (a.mass + b.mass)) * 2.2)
    applySuspensionJolt(b, hit.nx, hit.nz, intensity * (a.mass / (a.mass + b.mass)) * 2.2)

    // Tip over scooters when struck hard!
    if (b.kind === "scooter" && impactSpeed * (a.mass / 500) > 2.4) {
      b.tipped = Math.min(1, b.tipped + 0.85)
      b.tipSide = hit.nx * Math.cos(b.yaw) - hit.nz * Math.sin(b.yaw) >= 0 ? 1 : -1
    }
    if (a.kind === "scooter" && impactSpeed * (b.mass / 500) > 2.4) {
      a.tipped = Math.min(1, a.tipped + 0.85)
      a.tipSide = -hit.nx * Math.cos(a.yaw) + hit.nz * Math.sin(a.yaw) >= 0 ? 1 : -1
    }

    events.push({ x: hit.cx, z: hit.cz, intensity, kind: "car-car" })
  }
}

function resolveVehicleStatic(v: VehicleBody, world: PhysicsWorld, nav: NavGrid, events: CollisionEvent[]) {
  const radius = Math.hypot(v.halfW, v.halfL) + 0.4

  // 1. Exact building wall & map boundary segments vs OBB corners + center
  const segIds = queryGrid(world.segGrid, v.x, v.z, radius)
  if (segIds.length > 0) {
    const cornerRadius = v.kind === "car" ? 0.22 : 0.14
    for (let iter = 0; iter < 2; iter++) {
      const corners = obbCorners(v)
      for (const id of segIds) {
        const s = world.segments[id]
        for (const c of corners) {
          const cp = closestPointOnSegment(c[0], c[1], s)
          const dx = c[0] - cp.x
          const dz = c[1] - cp.z
          const d = Math.hypot(dx, dz)
          if (d >= cornerRadius) continue
          // Determine outward push direction
          let nx = s.nx
          let nz = s.nz
          const dotN = dx * s.nx + dz * s.nz
          if (d > 1e-5 && dotN < -0.25 * d) {
            // Corner penetrated past wall into building interior — push back along outward wall normal
            nx = s.nx
            nz = s.nz
          } else if (d > 1e-5) {
            nx = dx / d
            nz = dz / d
          }
          const depth = cornerRadius - Math.max(0, dotN)
          if (depth <= 0) continue
          v.x += nx * depth
          v.z += nz * depth
          const rx = c[0] - v.x
          const rz = c[1] - v.z
          const vCx = v.vx + v.omega * rz
          const vCz = v.vz - v.omega * rx
          const vn = vCx * nx + vCz * nz
          if (vn < 0) {
            const rCrossN = rz * nx - rx * nz
            const denom = v.invMass + rCrossN * rCrossN * v.invInertia
            const j = (-(1 + 0.22) * vn) / denom
            v.vx += j * nx * v.invMass
            v.vz += j * nz * v.invMass
            v.omega += rCrossN * j * v.invInertia
            // Wall scrape friction
            const tx = -nz
            const tz = nx
            const vt = vCx * tx + vCz * tz
            v.vx -= tx * vt * 0.18
            v.vz -= tz * vt * 0.18
            const impactSpeed = -vn
            if (impactSpeed > 1.2) {
              const intensity = Math.min(1, impactSpeed / 12)
              applySuspensionJolt(v, nx, nz, intensity * 1.4)
              events.push({ x: cp.x, z: cp.z, intensity, kind: "car-wall" })
            }
          }
        }
      }
    }
  }

  // Fallback containment against nav grid in case a vehicle spawned or squeezed into a blocked cell
  const navR = v.kind === "car" ? 0.85 : 0.36
  if (circleBlocked(nav, v.x, v.z, navR)) {
    const dirs = [
      [1, 0], [-1, 0], [0, 1], [0, -1],
      [0.707, 0.707], [-0.707, 0.707], [0.707, -0.707], [-0.707, -0.707],
    ]
    for (const step of [0.35, 0.75, 1.35]) {
      let freed = false
      for (const [ox, oz] of dirs) {
        if (!circleBlocked(nav, v.x + ox * step, v.z + oz * step, navR)) {
          v.x += ox * step
          v.z += oz * step
          v.vx *= 0.25
          v.vz *= 0.25
          freed = true
          break
        }
      }
      if (freed) break
    }
  }

  // 2. Solid static circles (trees, streetlamps, traffic lights, planters, decorative parked scooters)
  const circIds = queryGrid(world.circGrid, v.x, v.z, radius + 1.2)
  for (const id of circIds) {
    const c = world.circles[id]
    const hit = circleVsObb(c.x, c.z, c.r, v)
    if (!hit) continue
    // Normal points from vehicle to circle; push vehicle away (-nx, -nz)
    const nx = -hit.nx
    const nz = -hit.nz
    v.x += nx * hit.depth
    v.z += nz * hit.depth
    const rx = hit.px - v.x
    const rz = hit.pz - v.z
    const vCx = v.vx + v.omega * rz
    const vCz = v.vz - v.omega * rx
    const vn = vCx * nx + vCz * nz
    if (vn < 0) {
      const rCrossN = rz * nx - rx * nz
      const denom = v.invMass + rCrossN * rCrossN * v.invInertia
      const j = (-(1 + 0.25) * vn) / denom
      v.vx += j * nx * v.invMass
      v.vz += j * nz * v.invMass
      v.omega += rCrossN * j * v.invInertia
      const impactSpeed = -vn
      if (impactSpeed > 1.1) {
        const intensity = Math.min(1, impactSpeed / 11)
        applySuspensionJolt(v, nx, nz, intensity * 1.35)
        events.push({ x: hit.px, z: hit.pz, intensity, kind: "car-prop" })
      }
    }
  }

  // 3. Knockable light props (bollards, chalkboard A-frame signs, litter bins)
  for (const prop of world.props) {
    const dx = prop.x - v.x
    const dz = prop.z - v.z
    if (dx * dx + dz * dz > (radius + prop.r + 0.5) ** 2) continue
    const hit = circleVsObb(prop.x, prop.z, prop.r, v)
    if (!hit) continue
    const speed = Math.hypot(v.vx, v.vz)
    if (!prop.knocked && speed > 1.6) {
      prop.knocked = true
      const push = Math.max(3.5, speed * 1.15)
      prop.vx = hit.nx * push + v.vx * 0.35
      prop.vz = hit.nz * push + v.vz * 0.35
      prop.tiltDirX = hit.nx
      prop.tiltDirZ = hit.nz
      prop.tiltVel = Math.min(14, 5 + speed * 0.8)
      // Slight realistic drag on the striking vehicle
      v.vx *= 0.92
      v.vz *= 0.92
      applySuspensionJolt(v, -hit.nx, -hit.nz, Math.min(0.6, speed / 15))
      events.push({ x: prop.x, z: prop.z, intensity: Math.min(0.7, speed / 12), kind: "car-prop" })
    } else if (!prop.knocked) {
      // Gentle bump when moving very slowly
      v.x -= hit.nx * hit.depth
      v.z -= hit.nz * hit.depth
      v.vx *= 0.6
      v.vz *= 0.6
    }
  }

  // 4. Hard world border clamp
  v.x = Math.max(world.bounds.minX + v.halfW, Math.min(world.bounds.maxX - v.halfW, v.x))
  v.z = Math.max(world.bounds.minZ + v.halfW, Math.min(world.bounds.maxZ - v.halfW, v.z))
}

export function stepVehicles(
  vehicles: VehicleBody[],
  activeId: string | null,
  input: DriveInput,
  world: PhysicsWorld,
  nav: NavGrid,
  dt: number,
): CollisionEvent[] {
  const events: CollisionEvent[] = []
  const substeps = 2
  const h = Math.min(0.05, Math.max(0.001, dt)) / substeps

  for (let step = 0; step < substeps; step++) {
    for (const v of vehicles) {
      const isActive = v.id === activeId
      const isCar = v.kind === "car"
      const fx = Math.sin(v.yaw)
      const fz = Math.cos(v.yaw)
      const rx = -fz
      const rz = fx

      let vFwd = v.vx * fx + v.vz * fz
      let vLat = v.vx * rx + v.vz * rz

      if (isActive) {
        // Auto-right scooter when player gets on
        if (v.tipped > 0) v.tipped = Math.max(0, v.tipped - h * 4)

        const maxFwd = isCar ? 21 : 16.5
        const maxRev = isCar ? -5.5 : -3.2
        const accel = isCar ? 11.5 : 14.5
        const brakeDecel = isCar ? 22 : 19

        const targetSteer = input.steer * (isCar ? 0.56 : 0.68)
        v.steer += (targetSteer - v.steer) * Math.min(1, h * 9)

        const opposingBrake =
          input.brake || (input.throttle < -0.05 && vFwd > 0.6) || (input.throttle > 0.05 && vFwd < -0.6)
        v.braking = opposingBrake

        if (input.brake) {
          const drop = brakeDecel * h
          vFwd = Math.abs(vFwd) <= drop ? 0 : vFwd - Math.sign(vFwd) * drop
          v.pitchVel += Math.sign(vFwd) * 0.25 * h
        } else if (Math.abs(input.throttle) > 0.05) {
          if (opposingBrake) {
            const drop = brakeDecel * h
            vFwd = Math.abs(vFwd) <= drop ? 0 : vFwd - Math.sign(vFwd) * drop
            v.pitchVel -= Math.sign(vFwd) * 0.9 * h
          } else {
            const force = input.throttle > 0 ? accel : accel * 0.6
            vFwd += input.throttle * force * h
            v.pitchVel += input.throttle * (isCar ? 0.7 : 0.45) * h
          }
        } else {
          // Natural engine/rolling braking
          const drag = (isCar ? 2.4 : 3.2) * h
          vFwd = Math.abs(vFwd) <= drag ? 0 : vFwd - Math.sign(vFwd) * drag
        }

        vFwd = Math.max(maxRev, Math.min(maxFwd, vFwd))

        // Ackermann 轉向：右手座標系下右轉 (+steer) 應使 yaw 減小、左轉 (-steer) 使 yaw 增加
        const speedFactor = Math.min(1, Math.abs(vFwd) / 3.2)
        const dir = vFwd >= -0.05 ? 1 : -1
        const turnRate = -(isCar ? 2.15 : 2.65) * v.steer * dir * speedFactor
        v.omega += (turnRate - v.omega) * Math.min(1, h * (input.brake ? 5 : 11))

        // Tire lateral grip (drift slightly when handbraking or turning hard at high speed)
        const latGrip = input.brake ? 2.4 : isCar ? 8.2 : 10.5
        vLat *= Math.exp(-latGrip * h)

        // Cornering body roll (cars lean outward, scooters lean inward!)
        const cornerLatAccel = vFwd * v.omega
        const targetRoll = isCar ? Math.max(-0.11, Math.min(0.11, cornerLatAccel * 0.012)) : Math.max(-0.28, Math.min(0.28, -cornerLatAccel * 0.032))
        v.rollVel += (targetRoll - v.roll) * 28 * h
      } else {
        v.braking = false
        v.steer *= Math.exp(-6 * h)
        // Passive vehicle physics (when bumped/pushed by another vehicle!)
        const speed2 = v.vx * v.vx + v.vz * v.vz
        if (speed2 > 1e-4 || Math.abs(v.omega) > 1e-3) {
          // Tire rolling resistance along heading + strong lateral skid friction
          const rollFriction = isCar ? 3.8 : 5.2
          const latFriction = isCar ? 7.5 : 8.5
          vFwd *= Math.exp(-rollFriction * h)
          vLat *= Math.exp(-latFriction * h)
          if (Math.abs(vFwd) < 0.03) vFwd = 0
          if (Math.abs(vLat) < 0.03) vLat = 0
          v.omega *= Math.exp(-5.5 * h)
          if (Math.abs(v.omega) < 0.01) v.omega = 0
        }
      }

      v.vx = fx * vFwd + rx * vLat
      v.vz = fz * vFwd + rz * vLat

      v.x += v.vx * h
      v.z += v.vz * h
      v.yaw += v.omega * h

      const wheelR = isCar ? 0.34 : 0.24
      v.wheelSpin += (vFwd * h) / wheelR
      v.speed = vFwd

      // Damped harmonic oscillator for realistic suspension (pitch, roll, vertical bounce)
      const kSpring = isCar ? 34 : 44
      const cDamp = isCar ? 7.5 : 9.0
      v.pitchVel += (-kSpring * v.pitch - cDamp * v.pitchVel) * h
      v.pitch = Math.max(-0.14, Math.min(0.14, v.pitch + v.pitchVel * h))
      v.rollVel += (-kSpring * v.roll - cDamp * v.rollVel) * h
      v.roll = Math.max(-0.34, Math.min(0.34, v.roll + v.rollVel * h))
      v.bounceVel += (-55 * v.bounce - 9.5 * v.bounceVel) * h
      v.bounce = Math.max(-0.08, Math.min(0.12, v.bounce + v.bounceVel * h))
    }

    // Vehicle-to-vehicle rigid-body collisions (check any pair where at least one is active or moving)
    for (let i = 0; i < vehicles.length; i++) {
      const a = vehicles[i]
      const aMoving = a.id === activeId || a.vx * a.vx + a.vz * a.vz > 0.002 || Math.abs(a.omega) > 0.01
      for (let j = i + 1; j < vehicles.length; j++) {
        const b = vehicles[j]
        const bMoving = b.id === activeId || b.vx * b.vx + b.vz * b.vz > 0.002 || Math.abs(b.omega) > 0.01
        if (!aMoving && !bMoving) continue
        resolveVehiclePair(a, b, events)
      }
    }

    // Vehicle-to-world static walls, trees, poles, planters, and knockable props
    for (const v of vehicles) {
      const moving = v.id === activeId || v.vx * v.vx + v.vz * v.vz > 0.002 || Math.abs(v.omega) > 0.01
      if (!moving) continue
      resolveVehicleStatic(v, world, nav, events)
    }
  }

  // Update knocked street props (slide across pavement + topple onto ground)
  for (const prop of world.props) {
    if (!prop.knocked) continue
    prop.x += prop.vx * dt
    prop.z += prop.vz * dt
    prop.vx *= Math.exp(-4.2 * dt)
    prop.vz *= Math.exp(-4.2 * dt)
    if (prop.tilt < Math.PI * 0.48) {
      prop.tiltVel += 12 * dt
      prop.tilt = Math.min(Math.PI * 0.48, prop.tilt + prop.tiltVel * dt)
    }
  }

  return events
}

export function moveWalkerPhysics(
  x: number,
  z: number,
  dx: number,
  dz: number,
  radius: number,
  vehicles: VehicleBody[],
  world: PhysicsWorld,
  nav: NavGrid,
  agents?: { x: number; z: number }[],
): { x: number; z: number } {
  let nx = x + dx
  let nz = z + dz

  // 1. Building wall segments (smooth sliding along walls!)
  const segIds = queryGrid(world.segGrid, nx, nz, radius + 1.0)
  for (let iter = 0; iter < 2; iter++) {
    for (const id of segIds) {
      const s = world.segments[id]
      const cp = closestPointOnSegment(nx, nz, s)
      const ex = nx - cp.x
      const ez = nz - cp.z
      const d = Math.hypot(ex, ez)
      if (d < radius) {
        const px = d > 1e-5 ? ex / d : s.nx
        const pz = d > 1e-5 ? ez / d : s.nz
        nx += px * (radius - d)
        nz += pz * (radius - d)
      }
    }
  }

  // Fallback nav-grid safety check
  if (circleBlocked(nav, nx, nz, radius)) {
    if (!circleBlocked(nav, x + dx, z, radius)) {
      nx = x + dx
      nz = z
    } else if (!circleBlocked(nav, x, z + dz, radius)) {
      nx = x
      nz = z + dz
    } else {
      nx = x
      nz = z
    }
  }

  // 2. Solid collision against ALL vehicle OBBs (never walk through cars or scooters!)
  for (const v of vehicles) {
    const maxR = Math.hypot(v.halfW, v.halfL) + radius + 0.3
    const vx = nx - v.x
    const vz = nz - v.z
    if (vx * vx + vz * vz > maxR * maxR) continue
    const hit = circleVsObb(nx, nz, radius, v)
    if (hit) {
      nx += hit.nx * hit.depth
      nz += hit.nz * hit.depth
    }
  }

  // 3. Solid static street obstacles (trees, poles, planters, parked scooters)
  const circIds = queryGrid(world.circGrid, nx, nz, radius + 1.2)
  for (const id of circIds) {
    const c = world.circles[id]
    const ex = nx - c.x
    const ez = nz - c.z
    const minD = radius + c.r
    const d2 = ex * ex + ez * ez
    if (d2 < minD * minD) {
      const d = Math.sqrt(d2) || 0.001
      nx += (ex / d) * (minD - d)
      nz += (ez / d) * (minD - d)
    }
  }

  // 4. Upright street props (bollards, signs, bins)
  for (const prop of world.props) {
    if (prop.knocked) continue
    const ex = nx - prop.x
    const ez = nz - prop.z
    const minD = radius + prop.r
    const d2 = ex * ex + ez * ez
    if (d2 < minD * minD) {
      const d = Math.sqrt(d2) || 0.001
      nx += (ex / d) * (minD - d)
      nz += (ez / d) * (minD - d)
    }
  }

  // 5. Gentle shoulder-bump separation against nearby pedestrians
  if (agents) {
    const minP = radius + 0.32
    for (const a of agents) {
      const ex = nx - a.x
      const ez = nz - a.z
      const d2 = ex * ex + ez * ez
      if (d2 < minP * minP && d2 > 1e-6) {
        const d = Math.sqrt(d2)
        nx += (ex / d) * (minP - d) * 0.65
        nz += (ez / d) * (minP - d) * 0.65
      }
    }
  }

  nx = Math.max(world.bounds.minX + radius, Math.min(world.bounds.maxX - radius, nx))
  nz = Math.max(world.bounds.minZ + radius, Math.min(world.bounds.maxZ - radius, nz))
  return { x: nx, z: nz }
}

export function resolveVehiclePedestrians(
  vehicles: VehicleBody[],
  agents: Agent[],
  world: PhysicsWorld,
  nav: NavGrid,
  dt: number,
  onHit: (agent: Agent, speed: number) => void,
): CollisionEvent[] {
  const events: CollisionEvent[] = []
  const personR = 0.38

  for (const v of vehicles) {
    const speed = Math.hypot(v.vx, v.vz)
    if (speed < 1.0) continue
    const maxR = Math.hypot(v.halfW, v.halfL) + personR + 0.4
    for (const a of agents) {
      const dx = a.x - v.x
      const dz = a.z - v.z
      if (dx * dx + dz * dz > maxR * maxR) continue
      const hit = circleVsObb(a.x, a.z, personR, v)
      if (!hit) continue

      // Push pedestrian cleanly outside vehicle OBB
      a.x += hit.nx * (hit.depth + 0.08)
      a.z += hit.nz * (hit.depth + 0.08)

      const existing = world.agentImpacts.get(a.id)
      const launch = Math.max(3.2, speed * 0.92)
      const ivx = hit.nx * launch + v.vx * 0.45
      const ivz = hit.nz * launch + v.vz * 0.45
      const fallDur = speed > 3.2 ? Math.min(2.8, 1.2 + speed * 0.14) : 0.45
      world.agentImpacts.set(a.id, {
        vx: ivx,
        vz: ivz,
        fall: Math.max(existing?.fall ?? 0, fallDur),
        fallYaw: Math.atan2(ivx, ivz),
      })

      // Subtle deceleration & hood dip on the vehicle
      v.vx *= v.kind === "car" ? 0.94 : 0.78
      v.vz *= v.kind === "car" ? 0.94 : 0.78
      applySuspensionJolt(v, -hit.nx, -hit.nz, Math.min(0.65, speed / 12))

      if (!existing || existing.fall < 0.25) {
        onHit(a, speed)
        events.push({ x: a.x, z: a.z, intensity: Math.min(1, speed / 10), kind: "car-person" })
      }
    }
  }

  // Step knocked-back pedestrians (sliding + friction + standing back up)
  for (const a of agents) {
    const imp = world.agentImpacts.get(a.id)
    if (!imp) continue
    const next = moveWalkerPhysics(a.x, a.z, imp.vx * dt, imp.vz * dt, personR, vehicles, world, nav)
    a.x = next.x
    a.z = next.z
    imp.vx *= Math.exp(-5.5 * dt)
    imp.vz *= Math.exp(-5.5 * dt)
    imp.fall = Math.max(0, imp.fall - dt)
    if (imp.fall <= 0 && Math.hypot(imp.vx, imp.vz) < 0.1) {
      world.agentImpacts.delete(a.id)
    }
  }

  return events
}
