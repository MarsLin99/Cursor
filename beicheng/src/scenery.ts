import * as THREE from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import type { GameMap } from "./types"
import { hash } from "./types"

/**
 * 西門町的樣子：磁磚公寓、玻璃商場、騎樓、燈箱、紅磚步行街、路牌和機車。
 * 幾何來自開放街圖。立面是照這條街的建材重畫的，不是貼上街景照片。
 */

type Bucket = { pos: number[]; uv: number[]; nrm: number[] }

const geoCache = new Map<string, THREE.BufferGeometry>()
const matCache = new Map<string, THREE.MeshStandardMaterial>()

function sharedGeo(key: string, build: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let geo = geoCache.get(key)
  if (!geo) {
    geo = build()
    geoCache.set(key, geo)
  }
  return geo
}

function sharedMat(key: string, color: string, rough = 0.72, metal = 0.02): THREE.MeshStandardMaterial {
  const id = `${key}:${color}:${rough}:${metal}`
  let mat = matCache.get(id)
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal })
    matCache.set(id, mat)
  }
  return mat
}

function canvasTex(c: HTMLCanvasElement, repeat: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
  tex.anisotropy = 8
  return tex
}

function pair(draw: (g: CanvasRenderingContext2D, glow: boolean) => void, w: number, h: number, repeat: boolean) {
  const color = document.createElement("canvas")
  color.width = w
  color.height = h
  const glow = document.createElement("canvas")
  glow.width = w
  glow.height = h
  draw(color.getContext("2d")!, false)
  draw(glow.getContext("2d")!, true)
  return { map: canvasTex(color, repeat), emissiveMap: canvasTex(glow, repeat) }
}

function wallMaps(kind: string) {
  return pair((g, glow) => {
    if (glow) {
      g.fillStyle = "#000"
      g.fillRect(0, 0, 256, 128)
    }
    const wall =
      kind === "green" ? "#d5d2c4" : kind === "curtain" ? "#c5ced6" : kind === "hotel" ? "#d9e0e6" : kind === "brick" ? "#8d4038" : kind === "colonial" ? "#efe6d4" : "#e4d3b8"
    const mortar = kind === "brick" ? "#6d332c" : kind === "colonial" ? "#d9d0bc" : "#c9bba6"
    if (kind === "curtain" || kind === "hotel") {
      if (!glow) {
        g.fillStyle = "#8e99a4"
        g.fillRect(0, 0, 256, 128)
        g.fillStyle = "#1c2833"
        g.fillRect(8, 18, 240, 92)
        g.strokeStyle = "#d5dde3"
        g.lineWidth = 3
        for (let x = 8; x <= 248; x += 40) {
          g.beginPath()
          g.moveTo(x, 18)
          g.lineTo(x, 110)
          g.stroke()
        }
        g.fillStyle = "rgba(255,255,255,0.16)"
        g.fillRect(14, 24, 18, 80)
      } else {
        g.fillStyle = "#cfe3ff"
        g.fillRect(12, 22, 232, 84)
      }
      return
    }
    if (!glow) {
      g.fillStyle = wall
      g.fillRect(0, 0, 256, 128)
      g.strokeStyle = mortar
      g.lineWidth = 2
      for (let y = 0; y <= 128; y += kind === "brick" ? 14 : 22) {
        g.beginPath()
        g.moveTo(0, y)
        g.lineTo(256, y)
        g.stroke()
      }
      for (let x = 0; x <= 256; x += 32) {
        g.beginPath()
        g.moveTo(x, 0)
        g.lineTo(x, 128)
        g.stroke()
      }
    }
    for (let bay = 0; bay < 2; bay++) {
      const x = bay * 128 + 34
      if (!glow) {
        g.fillStyle = "#9aa3ab"
        g.fillRect(x - 4, 18, 68, 78)
      }
      const lit = bay === 0 || kind === "curtain" || kind === "hotel"
      g.fillStyle = glow ? (lit ? (bay === 0 ? "#ffbf80" : "#9ec4ff") : "#000") : lit ? "#1a2430" : "#10151c"
      g.fillRect(x, 22, 60, 70)
      if (!glow && kind !== "curtain") {
        g.fillStyle = "rgba(255,255,255,0.18)"
        g.fillRect(x + 4, 26, 16, 60)
      }
      if (!glow && bay === 0 && (kind === "tile" || kind === "green")) {
        g.fillStyle = "#eceff2"
        g.fillRect(x + 8, 96, 44, 16)
        g.fillStyle = "#9aa0a6"
        g.fillRect(x + 12, 100, 36, 6)
      }
      if (!glow && (kind === "tile" || kind === "green") && bay === 1) {
        g.strokeStyle = "#8d949b"
        g.strokeRect(x, 92, 60, 22)
        g.beginPath()
        g.moveTo(x, 103)
        g.lineTo(x + 60, 103)
        g.stroke()
      }
    }
  }, 256, 128, true)
}

function shopMaps(kind: string) {
  const band =
    kind === "food" ? "#d7263d" : kind === "night" ? "#f2c14e" : kind === "teal" ? "#148f77" : kind === "pink" ? "#e84393" : kind === "hotel" ? "#c6a15b" : kind === "brick" ? "#7a382f" : kind === "colonial" ? "#efe6d4" : "#2457d6"
  return pair((g, glow) => {
    if (glow) {
      g.fillStyle = "#000"
      g.fillRect(0, 0, 256, 160)
      g.fillStyle = band
      g.fillRect(0, 0, 256, 42)
      g.fillStyle = "#ffd7a8"
      g.fillRect(36, 96, 28, 22)
      g.fillRect(168, 108, 22, 16)
      return
    }
    g.fillStyle = band
    g.fillRect(0, 0, 256, 42)
    g.fillStyle = "rgba(255,255,255,0.35)"
    g.fillRect(0, 0, 256, 6)
    g.fillStyle = "rgba(255,255,255,0.85)"
    g.fillRect(18, 16, 92, 12)
    g.fillRect(124, 16, 46, 12)
    g.fillStyle = "#1b242c"
    g.fillRect(0, 42, 256, 118)
    g.strokeStyle = "#d5dde4"
    g.lineWidth = 3
    g.strokeRect(16, 58, 148, 86)
    g.beginPath()
    g.moveTo(90, 58)
    g.lineTo(90, 144)
    g.moveTo(16, 100)
    g.lineTo(164, 100)
    g.stroke()
    g.fillStyle = "rgba(190,220,235,0.28)"
    g.fillRect(24, 66, 28, 70)
    g.fillStyle = "#c8a36a"
    g.fillRect(176, 56, 62, 96)
    g.fillStyle = "#8d6b3a"
    g.fillRect(198, 96, 6, 40)
  }, 256, 160, true)
}

function paved(kind: "asphalt" | "walk" | "brick"): THREE.CanvasTexture {
  const c = document.createElement("canvas")
  c.width = 256
  c.height = 256
  const g = c.getContext("2d")!
  if (kind === "asphalt") {
    g.fillStyle = "#3a3e45"
    g.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 1800; i++) {
      const x = (i * 47) % 256
      const y = (i * 91) % 256
      const n = (Math.sin(i * 12.9898) * 43758.5453) % 1
      g.fillStyle = n > 0.5 ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.08)"
      g.fillRect(x, y, 2, 2)
    }
    g.strokeStyle = "rgba(0,0,0,0.25)"
    g.strokeRect(0.5, 0.5, 255, 255)
  } else if (kind === "walk") {
    g.fillStyle = "#cfc6b8"
    g.fillRect(0, 0, 256, 256)
    for (let y = 0; y < 256; y += 32) {
      for (let x = 0; x < 256; x += 32) {
        g.fillStyle = (x / 32 + y / 32) % 2 === 0 ? "#d4cdc2" : "#cec6ba"
        g.fillRect(x + 1, y + 1, 30, 30)
      }
    }
  } else {
    g.fillStyle = "#3a201c"
    g.fillRect(0, 0, 256, 256)
    for (let y = 0; y < 256; y += 20) {
      const shift = (y / 20) % 2 === 0 ? 0 : 18
      for (let x = -20; x < 256; x += 36) {
        g.fillStyle = (x / 36 + y / 20) % 2 === 0 ? "#a15c52" : "#8c4d44"
        g.fillRect(x + shift + 2, y + 2, 32, 16)
      }
    }
  }
  return canvasTex(c, true)
}

function skyTex(mode: "day" | "dusk" | "night"): THREE.CanvasTexture {
  const c = document.createElement("canvas")
  c.width = 32
  c.height = 256
  const g = c.getContext("2d")!
  const grad = g.createLinearGradient(0, 0, 0, 256)
  if (mode === "day") {
    grad.addColorStop(0, "#6eb6ef")
    grad.addColorStop(0.72, "#b9ddf5")
    grad.addColorStop(1, "#efe6d4")
  } else if (mode === "dusk") {
    grad.addColorStop(0, "#24315f")
    grad.addColorStop(0.55, "#d2654a")
    grad.addColorStop(1, "#f0b27a")
  } else {
    grad.addColorStop(0, "#070b16")
    grad.addColorStop(0.7, "#141822")
    grad.addColorStop(1, "#2a211c")
  }
  g.fillStyle = grad
  g.fillRect(0, 0, 32, 256)
  if (mode === "night") {
    g.fillStyle = "#fff"
    for (let i = 0; i < 40; i++) {
      g.fillRect((i * 53) % 32, (i * 37) % 180, 1, 1)
    }
  }
  const tex = canvasTex(c, false)
  tex.wrapS = THREE.RepeatWrapping
  return tex
}

function bucket(): Bucket {
  return { pos: [], uv: [], nrm: [] }
}

function pushQuad(b: Bucket, ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, dx: number, dy: number, dz: number, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
  const ux = bx - ax
  const uy = by - ay
  const uz = bz - az
  const vx = dx - ax
  const vy = dy - ay
  const vz = dz - az
  let nx = uy * vz - uz * vy
  let ny = uz * vx - ux * vz
  let nz = ux * vy - uy * vx
  const len = Math.hypot(nx, ny, nz) || 1
  nx /= len
  ny /= len
  nz /= len
  const verts = [
    [ax, ay, az, u0, v0],
    [bx, by, bz, u1, v0],
    [cx, cy, cz, u1, v1],
    [ax, ay, az, u0, v0],
    [cx, cy, cz, u1, v1],
    [dx, dy, dz, u0, v1],
  ]
  for (const v of verts) {
    b.pos.push(v[0], v[1], v[2])
    b.nrm.push(nx, ny, nz)
    b.uv.push(v[3], v[4])
  }
}

function pushBox(b: Bucket, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, yaw = 0) {
  const hx = sx / 2
  const hy = sy / 2
  const hz = sz / 2
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  const p = (x: number, y: number, z: number): [number, number, number] => [cx + x * c + z * s, cy + y, cz - x * s + z * c]
  const corners = [
    p(-hx, -hy, -hz),
    p(hx, -hy, -hz),
    p(hx, hy, -hz),
    p(-hx, hy, -hz),
    p(-hx, -hy, hz),
    p(hx, -hy, hz),
    p(hx, hy, hz),
    p(-hx, hy, hz),
  ]
  const faces: [number, number, number, number][] = [
    [0, 1, 2, 3],
    [5, 4, 7, 6],
    [4, 0, 3, 7],
    [1, 5, 6, 2],
    [3, 2, 6, 7],
    [4, 5, 1, 0],
  ]
  for (const f of faces) {
    const a = corners[f[0]]
    const b2 = corners[f[1]]
    const c2 = corners[f[2]]
    const d = corners[f[3]]
    pushQuad(b, a[0], a[1], a[2], b2[0], b2[1], b2[2], c2[0], c2[1], c2[2], d[0], d[1], d[2])
  }
}

function pushGeometry(b: Bucket, geo: THREE.BufferGeometry, x: number, y: number, z: number, s: number) {
  const pos = geo.attributes.position
  const nrm = geo.attributes.normal
  const uv = geo.attributes.uv
  for (let i = 0; i < pos.count; i++) {
    b.pos.push(pos.getX(i) * s + x, pos.getY(i) * s + y, pos.getZ(i) * s + z)
    b.nrm.push(nrm?.getX(i) ?? 0, nrm?.getY(i) ?? 1, nrm?.getZ(i) ?? 0)
    b.uv.push(uv?.getX(i) ?? 0, uv?.getY(i) ?? 0)
  }
}

function trunkGeo(): THREE.BufferGeometry {
  return sharedGeo("tree-trunk", () => new THREE.CylinderGeometry(0.12, 0.16, 2.2, 6).toNonIndexed())
}

function canopyGeo(): THREE.BufferGeometry {
  return sharedGeo("tree-canopy", () => new THREE.SphereGeometry(0.82, 10, 7).toNonIndexed())
}

function verticalNeon(text: string, bg: string): THREE.Mesh {
  const c = document.createElement("canvas")
  c.width = 160
  c.height = 512
  const g = c.getContext("2d")!
  g.fillStyle = bg
  g.fillRect(0, 0, 160, 512)
  g.fillStyle = "rgba(255,255,255,0.35)"
  g.fillRect(0, 0, 10, 512)
  g.save()
  g.translate(108, 40)
  g.rotate(Math.PI / 2)
  g.fillStyle = "#fffaf3"
  g.font = "700 78px 'Noto Sans TC', sans-serif"
  g.textBaseline = "middle"
  g.fillText(text, 0, 0)
  g.restore()
  const tex = canvasTex(c, false)
  return new THREE.Mesh(
    new THREE.PlaneGeometry(0.7, 2.6),
    new THREE.MeshStandardMaterial({
      map: tex,
      emissive: new THREE.Color("#ffffff"),
      emissiveMap: tex,
      emissiveIntensity: 0.7,
      roughness: 0.4,
      side: THREE.DoubleSide,
    }),
  )
}

function meshOf(b: Bucket, material: THREE.Material): THREE.Mesh | null {
  if (b.pos.length < 9) return null
  const geo = new THREE.BufferGeometry()
  geo.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3))
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(b.nrm, 3))
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(b.uv, 2))
  return new THREE.Mesh(geo, material)
}

function mappedMat(maps: { map: THREE.Texture; emissiveMap: THREE.Texture }, rough: number, metal: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: maps.map,
    emissive: new THREE.Color("#ffffff"),
    emissiveMap: maps.emissiveMap,
    emissiveIntensity: 0.25,
    roughness: rough,
    metalness: metal,
    side: THREE.DoubleSide,
  })
}

function soften(b: GameMap["buildings"][number]): [number, number][] | null {
  if (b.name.includes("地下街")) return null
  if (b.name.includes("紅樓") || b.name.includes("中山堂")) return b.pts
  if (b.name.includes("停車場") || b.kind === "parking") {
    const cx = b.pts.reduce((s, p) => s + p[0], 0) / b.pts.length
    const cz = b.pts.reduce((s, p) => s + p[1], 0) / b.pts.length
    return b.pts.map(([x, z]) => [cx + (x - cx) * 0.82, cz + (z - cz) * 0.82])
  }
  return b.pts
}

function lookOf(b: GameMap["buildings"][number]): string {
  if (b.name.includes("紅樓") || b.palette === "brick" || b.kind === "temple") return "brick"
  if (b.name.includes("中山堂") || b.palette === "colonial" || b.kind === "public" || b.kind === "government") return "colonial"
  if (b.kind === "hotel" || b.palette === "hotel") return "hotel"
  if (b.kind === "commercial" || b.kind === "retail" || b.kind === "office") return "curtain"
  return hash(b.id) > 0.55 ? "green" : "tile"
}

function shopKind(look: string, id: string): string {
  if (look === "brick") return "brick"
  if (look === "colonial") return "colonial"
  if (look === "hotel") return "hotel"
  const n = hash(id + ":shop")
  if (n > 0.75) return "food"
  if (n > 0.5) return "night"
  if (n > 0.25) return "teal"
  return "pink"
}

function centroid(pts: [number, number][]): [number, number] {
  let x = 0
  let z = 0
  for (const p of pts) {
    x += p[0]
    z += p[1]
  }
  return [x / pts.length, z / pts.length]
}

function longestEdge(pts: [number, number][]): { ax: number; az: number; bx: number; bz: number; len: number } | null {
  let best: { ax: number; az: number; bx: number; bz: number; len: number } | null = null
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (!best || len > best.len) best = { ax: a[0], az: a[1], bx: b[0], bz: b[1], len }
  }
  return best
}

function outward(edge: { ax: number; az: number; bx: number; bz: number }, cx: number, cz: number): [number, number] {
  const dx = edge.bx - edge.ax
  const dz = edge.bz - edge.az
  const len = Math.hypot(dx, dz) || 1
  let nx = -dz / len
  let nz = dx / len
  const mx = (edge.ax + edge.bx) / 2
  const mz = (edge.az + edge.bz) / 2
  if ((mx + nx - cx) ** 2 + (mz + nz - cz) ** 2 < (mx - cx) ** 2 + (mz - cz) ** 2) {
    nx = -nx
    nz = -nz
  }
  return [nx, nz]
}

function addWalls(upper: Bucket, shop: Bucket, pts: [number, number][], height: number) {
  const floors = Math.max(1, (height - 3.15) / 3.15)
  let u = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (len < 0.35) continue
    const u1 = u + len / 3.4
    pushQuad(shop, a[0], 0.05, a[1], b[0], 0.05, b[1], b[0], 3.15, b[1], a[0], 3.15, a[1], u, 0, u1, 1)
    if (height > 3.4) {
      const uu = u + len / 4.2
      pushQuad(upper, a[0], 3.15, a[1], b[0], 3.15, b[1], b[0], height, b[1], a[0], height, a[1], u, 0, uu, floors)
    }
    u = u1
  }
}

function roofMesh(pts: [number, number][], y: number, material: THREE.Material): THREE.Mesh | null {
  try {
    const shape = new THREE.Shape()
    shape.moveTo(pts[0][0], -pts[0][1])
    for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], -pts[i][1])
    const geo = new THREE.ShapeGeometry(shape)
    geo.rotateX(-Math.PI / 2)
    geo.translate(0, y, 0)
    return new THREE.Mesh(geo, material)
  } catch {
    return null
  }
}

function ribbon(b: Bucket, pts: [number, number][], width: number, y: number) {
  let dist = 0
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0]
    const az = pts[i][1]
    const bx = pts[i + 1][0]
    const bz = pts[i + 1][1]
    const len = Math.hypot(bx - ax, bz - az) || 1
    const nx = (-(bz - az) / len) * width * 0.5
    const nz = ((bx - ax) / len) * width * 0.5
    const u0 = dist / 4
    const u1 = (dist + len) / 4
    pushQuad(
      b,
      ax + nx, y, az + nz,
      ax - nx, y, az - nz,
      bx - nx, y, bz - nz,
      bx + nx, y, bz + nz,
      u0, 0, u1, width / 4,
    )
    dist += len
  }
}

function nearestRoad(map: GameMap, x: number, z: number): { yaw: number; px: number; pz: number } | null {
  let best = 1e9
  let yaw = 0
  let px = x
  let pz = z
  for (const road of map.roads) {
    for (let i = 0; i < road.pts.length - 1; i++) {
      const a = road.pts[i]
      const b = road.pts[i + 1]
      const dx = b[0] - a[0]
      const dz = b[1] - a[1]
      const l2 = dx * dx + dz * dz || 1
      let t = ((x - a[0]) * dx + (z - a[1]) * dz) / l2
      t = Math.max(0, Math.min(1, t))
      const qx = a[0] + dx * t
      const qz = a[1] + dz * t
      const d = (qx - x) ** 2 + (qz - z) ** 2
      if (d < best) {
        best = d
        yaw = Math.atan2(dx, dz)
        px = qx
        pz = qz
      }
    }
  }
  return best > 80 * 80 ? null : { yaw, px, pz }
}

function lightBox(text: string, bg: string): THREE.Mesh {
  const c = document.createElement("canvas")
  c.width = 512
  c.height = 160
  const g = c.getContext("2d")!
  g.fillStyle = bg
  g.fillRect(0, 0, 512, 160)
  g.fillStyle = "rgba(255,255,255,0.45)"
  g.fillRect(0, 0, 512, 10)
  g.fillStyle = bg === "#f2c14e" || bg === "#efe6d4" ? "#1a1208" : "#fffaf3"
  g.font = "700 72px 'Noto Sans TC', sans-serif"
  g.textBaseline = "middle"
  g.fillText(text.length > 10 ? `${text.slice(0, 10)}…` : text, 24, 86)
  const mat = new THREE.MeshStandardMaterial({
    map: canvasTex(c, false),
    emissive: new THREE.Color("#ffffff"),
    emissiveMap: canvasTex(c, false),
    emissiveIntensity: 0.55,
    roughness: 0.45,
    side: THREE.DoubleSide,
  })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 1.12), mat)
  return mesh
}

function streetPlate(text: string): THREE.Group {
  const g = new THREE.Group()
  const pole = new THREE.Mesh(sharedGeo("pole", () => new THREE.CylinderGeometry(0.06, 0.07, 3.2, 6)), sharedMat("pole", "#c5c8cc", 0.4, 0.5))
  pole.position.y = 1.6
  const c = document.createElement("canvas")
  c.width = 512
  c.height = 128
  const ctx = c.getContext("2d")!
  ctx.fillStyle = "#0d6b43"
  ctx.fillRect(0, 0, 512, 128)
  ctx.strokeStyle = "#f4f7f2"
  ctx.lineWidth = 10
  ctx.strokeRect(8, 8, 496, 112)
  ctx.fillStyle = "#f4f7f2"
  ctx.font = "700 64px 'Noto Sans TC', sans-serif"
  ctx.textBaseline = "middle"
  ctx.fillText(text, 28, 68)
  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 0.6),
    new THREE.MeshStandardMaterial({
      map: canvasTex(c, false),
      emissive: "#d9ffe8",
      emissiveIntensity: 0.15,
      roughness: 0.5,
      side: THREE.DoubleSide,
    }),
  )
  board.position.y = 3.15
  g.add(pole, board)
  return g
}

export function signSprite(text: string, accent: string): THREE.Sprite {
  const c = document.createElement("canvas")
  c.width = 512
  c.height = 128
  const g = c.getContext("2d")!
  g.fillStyle = "rgba(10, 8, 12, 0.9)"
  g.fillRect(0, 0, 512, 128)
  g.fillStyle = accent
  g.fillRect(0, 0, 12, 128)
  g.font = "600 54px 'Noto Sans TC', sans-serif"
  g.fillStyle = "#fff6e8"
  g.textBaseline = "middle"
  g.fillText(text.length > 12 ? `${text.slice(0, 12)}…` : text, 28, 66)
  const tex = canvasTex(c, false)
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }))
  sprite.scale.set(8.4, 2.1, 1)
  return sprite
}

export interface District {
  objects: THREE.Object3D[]
  facadeMats: THREE.MeshStandardMaterial[]
  sky: THREE.Mesh
  skies: { day: THREE.Texture; dusk: THREE.Texture; night: THREE.Texture }
  lamps: THREE.PointLight[]
}

export function buildDistrict(map: GameMap): District {
  const objects: THREE.Object3D[] = []
  const facadeMats: THREE.MeshStandardMaterial[] = []
  const groundTex = paved("walk")
  groundTex.repeat.set(80, 80)
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(900, 900),
    new THREE.MeshStandardMaterial({ map: groundTex, color: 0xd5cec2, roughness: 0.95 }),
  )
  ground.rotation.x = -Math.PI / 2
  objects.push(ground)

  const asphalt = bucket()
  const walk = bucket()
  const brick = bucket()
  const dashes = bucket()
  const zebras = bucket()
  for (const road of map.roads) {
    const ped = road.kind === "pedestrian" || road.kind === "living_street"
    if (ped) ribbon(brick, road.pts, road.width, 0.04)
    else {
      ribbon(walk, road.pts, road.width + 3.4, 0.02)
      ribbon(asphalt, road.pts, road.width * 0.78, 0.045)
      if (road.kind === "primary" || road.kind === "secondary" || road.kind === "tertiary") {
        let run = 0
        for (let i = 0; i < road.pts.length - 1; i++) {
          const a = road.pts[i]
          const b = road.pts[i + 1]
          const len = Math.hypot(b[0] - a[0], b[1] - a[1])
          const steps = Math.max(1, Math.floor(len / 4))
          for (let s = 0; s < steps; s++) {
            if (run++ % 2 === 0) continue
            const t0 = s / steps
            const t1 = (s + 0.55) / steps
            ribbon(
              dashes,
              [
                [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0],
                [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1],
              ],
              0.16,
              0.055,
            )
          }
          if (road.kind === "primary" && len > 28 && i % 3 === 0) {
            const mx = (a[0] + b[0]) / 2
            const mz = (a[1] + b[1]) / 2
            const yaw = Math.atan2(b[0] - a[0], b[1] - a[1])
            const span = road.width * 0.72
            for (let k = -4; k <= 4; k++) {
              const ox = Math.sin(yaw) * k * 0.85
              const oz = Math.cos(yaw) * k * 0.85
              pushBox(zebras, mx + ox, 0.06, mz + oz, span, 0.025, 0.4, yaw)
            }
          }
        }
      }
    }
  }
  const asphaltMat = new THREE.MeshStandardMaterial({ map: paved("asphalt"), roughness: 0.96, metalness: 0.04, side: THREE.DoubleSide })
  const walkMat = new THREE.MeshStandardMaterial({ map: paved("walk"), roughness: 0.9, side: THREE.DoubleSide })
  const brickMat = new THREE.MeshStandardMaterial({ map: paved("brick"), roughness: 0.88, side: THREE.DoubleSide })
  const dashMat = new THREE.MeshStandardMaterial({ color: "#f2efe4", roughness: 0.6, side: THREE.DoubleSide })
  const zebraMat = new THREE.MeshStandardMaterial({ color: "#f7f4ee", roughness: 0.55, side: THREE.DoubleSide })
  for (const [b, mat] of [
    [asphalt, asphaltMat],
    [walk, walkMat],
    [brick, brickMat],
    [dashes, dashMat],
    [zebras, zebraMat],
  ] as const) {
    const mesh = meshOf(b, mat)
    if (mesh) objects.push(mesh)
  }

  const styles = ["tile", "green", "curtain", "brick", "colonial", "hotel"]
  const shops = ["food", "night", "teal", "pink", "hotel", "brick", "colonial", "blue"]
  const upperMat = new Map<string, THREE.MeshStandardMaterial>()
  const shopMat = new Map<string, THREE.MeshStandardMaterial>()
  for (const s of styles) {
    const mat = mappedMat(wallMaps(s), s === "curtain" || s === "hotel" ? 0.35 : 0.82, s === "curtain" ? 0.25 : 0.02)
    upperMat.set(s, mat)
    facadeMats.push(mat)
  }
  for (const s of shops) {
    const mat = mappedMat(shopMaps(s === "blue" ? "teal" : s), 0.4, 0.12)
    shopMat.set(s, mat)
    facadeMats.push(mat)
  }
  const uppers = new Map<string, Bucket>()
  const grounds = new Map<string, Bucket>()
  const roofs: THREE.Mesh[] = []
  const roofMat = new THREE.MeshStandardMaterial({ color: "#6a6e74", roughness: 0.9, side: THREE.DoubleSide })
  const tanks = bucket()
  const columns = bucket()
  const slabs = bucket()
  const awnings = bucket()
  for (const b of map.buildings) {
    const pts = soften(b)
    if (!pts || pts.length < 3) continue
    const look = lookOf(b)
    const low = b.name.includes("停車場") || b.kind === "parking"
    const height = low ? 2.6 : Math.max(look === "brick" ? 8 : 6, Math.min(48, b.levels) * 3.15)
    const upper = uppers.get(look) ?? bucket()
    const shop = grounds.get(shopKind(look, b.id)) ?? bucket()
    uppers.set(look, upper)
    grounds.set(shopKind(look, b.id), shop)
    if (height <= 3.2) addWalls(shop, shop, pts, height)
    else addWalls(upper, shop, pts, height)
    const roof = roofMesh(pts, height + 0.05, roofMat)
    if (roof) roofs.push(roof)
    const [cx, cz] = centroid(pts)
    if (!low && height > 9 && hash(b.id + ":tank") > 0.35) {
      pushBox(tanks, cx, height + 0.7, cz, 1.5, 1.1, 1.1)
      pushBox(tanks, cx + 0.2, height + 1.35, cz, 0.5, 0.25, 0.5)
    }
    const edge = longestEdge(pts)
    if (edge && edge.len > 8 && height > 6 && look !== "brick" && look !== "colonial") {
      const [nx, nz] = outward(edge, cx, cz)
      const dx = edge.bx - edge.ax
      const dz = edge.bz - edge.az
      const yaw = Math.atan2(dx, dz)
      const count = Math.min(8, Math.max(2, Math.floor(edge.len / 3.4)))
      for (let i = 1; i < count; i++) {
        const t = i / count
        const x = edge.ax + dx * t + nx * 1.35
        const z = edge.az + dz * t + nz * 1.35
        pushBox(columns, x, 1.6, z, 0.28, 3.1, 0.28)
      }
      const mx = (edge.ax + edge.bx) / 2 + nx * 0.7
      const mz = (edge.az + edge.bz) / 2 + nz * 0.7
      pushBox(slabs, mx, 3.2, mz, Math.min(edge.len, 18), 0.16, 1.5, yaw)
      const ax = (edge.ax + edge.bx) / 2 + nx * 1.15
      const az = (edge.az + edge.bz) / 2 + nz * 1.15
      pushBox(awnings, ax, 3.05, az, Math.min(edge.len * 0.72, 8), 0.08, 1.15, yaw)
    }
  }
  for (const [key, b] of uppers) {
    const mesh = meshOf(b, upperMat.get(key) ?? upperMat.get("tile")!)
    if (mesh) objects.push(mesh)
  }
  for (const [key, b] of grounds) {
    const mesh = meshOf(b, shopMat.get(key) ?? shopMat.get("teal")!)
    if (mesh) objects.push(mesh)
  }
  if (roofs.length) {
    const merged = mergeGeometries(roofs.map((m) => m.geometry as THREE.BufferGeometry), false)
    if (merged) objects.push(new THREE.Mesh(merged, roofMat))
  }
  const tankMesh = meshOf(tanks, sharedMat("tank", "#f4f1ea", 0.6, 0.1))
  const columnMesh = meshOf(columns, sharedMat("column", "#d7d2c8", 0.75, 0.05))
  const slabMesh = meshOf(slabs, sharedMat("slab", "#b7b1a6", 0.8, 0))
  const awningMesh = meshOf(awnings, sharedMat("awning", "#c23b4a", 0.55, 0))
  for (const mesh of [tankMesh, columnMesh, slabMesh, awningMesh]) if (mesh) objects.push(mesh)

  const plates = ["漢中街", "成都路", "峨眉街", "武昌街一段", "中華路一段", "昆明街", "寶慶路", "衡陽路", "西寧南路", "漢口街一段", "內江街", "康定路"]
  for (const name of plates) {
    const road = map.roads.find((r) => r.name === name)
    if (!road || road.pts.length < 2) continue
    const mid = road.pts[Math.floor(road.pts.length / 2)]
    const nxt = road.pts[Math.min(road.pts.length - 1, Math.floor(road.pts.length / 2) + 1)]
    const plate = streetPlate(name)
    const yaw = Math.atan2(nxt[0] - mid[0], nxt[1] - mid[1])
    const nx = -Math.sin(yaw)
    const nz = -Math.cos(yaw)
    plate.position.set(mid[0] + nx * (road.width * 0.45), 0, mid[1] + nz * (road.width * 0.45))
    plate.rotation.y = yaw
    objects.push(plate)
  }

  const named = ["7-Eleven", "7-ELEVEN", "全家", "萊爾富", "阿宗", "老天祿", "西門紅樓", "中山堂", "喜滿客", "秀泰", "誠品", "麥當勞", "星巴克", "屈臣氏", "金峰", "派出所", "鼎泰豐", "捷運", "永和", "頂呱呱"]
  const accents = ["#d7263d", "#f2c14e", "#148f77", "#2457d6", "#e84393", "#111111"]
  const seen = new Set<string>()
  let signs = 0
  for (const p of map.places) {
    if (signs > 46) break
    if (!named.some((n) => p.name.includes(n))) continue
    if (seen.has(p.name)) continue
    seen.add(p.name)
    const bg = p.name.includes("紅樓") ? "#8d4038" : p.name.includes("捷運") ? "#f2c14e" : accents[signs % accents.length]
    const board = lightBox(p.name.replace("西門捷運站", "捷運西門站"), bg)
    const road = nearestRoad(map, p.x, p.z)
    board.position.set(p.x, p.cat === "landmark" ? 6.2 : 4.35, p.z)
    if (road) board.lookAt(road.px, board.position.y, road.pz)
    objects.push(board)
    signs++
  }

  let exits = 0
  for (const p of map.places) {
    if (exits > 6 || !p.name.includes("捷運")) continue
    exits++
    const g = new THREE.Group()
    const post = sharedGeo("mrt-post", () => new THREE.BoxGeometry(0.18, 2.8, 0.18))
    const postMat = sharedMat("mrt", "#b08968", 0.6, 0.1)
    for (const [x, z] of [[-1.1, -0.7], [1.1, -0.7], [-1.1, 0.7], [1.1, 0.7]] as const) {
      const m = new THREE.Mesh(post, postMat)
      m.position.set(x, 1.4, z)
      g.add(m)
    }
    const cap = new THREE.Mesh(sharedGeo("mrt-cap", () => new THREE.BoxGeometry(2.6, 0.16, 1.8)), sharedMat("mrt-cap", "#8d6a45", 0.55, 0.08))
    cap.position.y = 2.85
    const stair = new THREE.Mesh(sharedGeo("mrt-stair", () => new THREE.BoxGeometry(1.6, 0.35, 1.2)), sharedMat("stair", "#d7d2c8", 0.8, 0))
    stair.position.set(0, 0.2, 0)
    g.add(cap, stair)
    g.position.set(p.x, 0, p.z)
    objects.push(g)
  }

  const trees = bucket()
  const leaves = bucket()
  const lamps = bucket()
  const heads = bucket()
  const lights: THREE.PointLight[] = []
  let treeN = 0
  let lampN = 0
  for (const road of map.roads) {
    const ped = road.kind === "pedestrian" || road.kind === "living_street" || road.kind === "residential"
    if (!ped && road.kind !== "primary" && road.kind !== "secondary") continue
    for (let i = 0; i < road.pts.length - 1; i++) {
      const a = road.pts[i]
      const b = road.pts[i + 1]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (len < 14) continue
      const dx = b[0] - a[0]
      const dz = b[1] - a[1]
      const nx = -dz / len
      const nz = dx / len
      const side = road.width * 0.48 + 0.4
      if (ped && treeN < 70 && len > 16) {
        const t = 0.5
        const x = a[0] + dx * t + nx * side
        const z = a[1] + dz * t + nz * side
        pushGeometry(trees, trunkGeo(), x, 1.15, z, 1)
        pushGeometry(leaves, canopyGeo(), x, 2.55, z, 1)
        treeN++
      }
      if (lampN < 48 && (road.kind === "primary" || road.kind === "secondary" || road.kind === "pedestrian")) {
        const x = a[0] + dx * 0.35 - nx * side
        const z = a[1] + dz * 0.35 - nz * side
        pushBox(lamps, x, 2.6, z, 0.1, 5.2, 0.1)
        pushBox(heads, x, 5.25, z, 0.55, 0.12, 0.28)
        if (lights.length < 10 && hash(`${x.toFixed(0)}:${z.toFixed(0)}`) > 0.72) {
          const light = new THREE.PointLight("#ffd2a8", 0, 18, 2)
          light.position.set(x, 5.1, z)
          lights.push(light)
        }
        lampN++
      }
    }
  }
  const trunk = meshOf(trees, sharedMat("trunk", "#6b4a32", 0.9, 0))
  const leaf = meshOf(leaves, sharedMat("leaf", "#2f6a3c", 0.85, 0))
  const pole = meshOf(lamps, sharedMat("lamp", "#d9dde2", 0.35, 0.6))
  const head = meshOf(heads, new THREE.MeshStandardMaterial({ color: "#fff1d2", emissive: "#ffd7a1", emissiveIntensity: 0.8, roughness: 0.4 }))
  for (const mesh of [trunk, leaf, pole, head]) if (mesh) objects.push(mesh)
  objects.push(...lights)

  const parked = parkedScooters(map)
  if (parked) objects.push(parked)

  const bannerText = ["熱炒", "服裝", "電影", "奶茶", "夾娃娃", "唱片", "美甲", "網咖"]
  const bannerColor = ["#ff2d55", "#ffb703", "#3a86ff", "#06d6a0", "#e85aad", "#ff6b35", "#f4d35e", "#c77dff"]
  let bannerN = 0
  for (const road of map.roads) {
    if (road.kind !== "pedestrian" || road.pts.length < 2 || bannerN >= bannerText.length) continue
    const board = verticalNeon(bannerText[bannerN], bannerColor[bannerN])
    const mid = road.pts[Math.floor(road.pts.length / 2)]
    const nxt = road.pts[Math.min(road.pts.length - 1, Math.floor(road.pts.length / 2) + 1)]
    const yaw = Math.atan2(nxt[0] - mid[0], nxt[1] - mid[1])
    const nx = -Math.sin(yaw)
    const nz = -Math.cos(yaw)
    board.position.set(mid[0] + nx * road.width * 0.46, 5.1, mid[1] + nz * road.width * 0.46)
    board.lookAt(mid[0], 5.1, mid[1])
    objects.push(board)
    bannerN++
  }

  const skies = { day: skyTex("day"), dusk: skyTex("dusk"), night: skyTex("night") }
  const sky = new THREE.Mesh(new THREE.SphereGeometry(420, 20, 12), new THREE.MeshBasicMaterial({ map: skies.night, side: THREE.BackSide, depthWrite: false }))
  objects.push(sky)

  return { objects, facadeMats, sky, skies, lamps: lights }
}

function parkedScooters(map: GameMap): THREE.InstancedMesh | null {
  const geo = scooterGeometry()
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.25 })
  const spots: { x: number; z: number; yaw: number }[] = []
  for (const road of map.roads) {
    if (road.kind === "primary") continue
    for (let i = 0; i < road.pts.length - 1 && spots.length < 55; i++) {
      const a = road.pts[i]
      const b = road.pts[i + 1]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (len < 18) continue
      const dx = (b[0] - a[0]) / len
      const dz = (b[1] - a[1]) / len
      const nx = -dz
      const nz = dx
      const x = a[0] + dx * len * 0.45 + nx * road.width * 0.34
      const z = a[1] + dz * len * 0.45 + nz * road.width * 0.34
      spots.push({ x, z, yaw: Math.atan2(dx, dz) })
    }
  }
  if (!spots.length) return null
  const mesh = new THREE.InstancedMesh(geo, mat, spots.length)
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const s = new THREE.Vector3(1, 1, 1)
  spots.forEach((spot, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), spot.yaw)
    m.compose(new THREE.Vector3(spot.x, 0, spot.z), q, s)
    mesh.setMatrixAt(i, m)
  })
  return mesh
}

function paintMerge(parts: { geo: THREE.BufferGeometry; color: string }[]): THREE.BufferGeometry {
  const painted = parts.map((part) => {
    const geo = part.geo.clone()
    const color = new THREE.Color(part.color)
    const arr = new Float32Array(geo.attributes.position.count * 3)
    for (let i = 0; i < geo.attributes.position.count; i++) {
      arr[i * 3] = color.r
      arr[i * 3 + 1] = color.g
      arr[i * 3 + 2] = color.b
    }
    geo.setAttribute("color", new THREE.BufferAttribute(arr, 3))
    return geo
  })
  return mergeGeometries(painted, false) ?? painted[0]
}

function scooterGeometry(): THREE.BufferGeometry {
  return sharedGeo("scooter-baked", () =>
    paintMerge([
      { geo: new THREE.BoxGeometry(0.42, 0.28, 1.15).translate(0, 0.42, 0.02), color: "#f4f4f4" },
      { geo: new THREE.BoxGeometry(0.46, 0.42, 0.36).translate(0, 0.58, 0.48), color: "#f4f4f4" },
      { geo: new THREE.BoxGeometry(0.34, 0.1, 0.46).translate(0, 0.66, -0.16), color: "#1a1a1a" },
      { geo: new THREE.CylinderGeometry(0.2, 0.2, 0.08, 12).rotateZ(Math.PI / 2).translate(0, 0.2, 0.52), color: "#151515" },
      { geo: new THREE.CylinderGeometry(0.2, 0.2, 0.08, 12).rotateZ(Math.PI / 2).translate(0, 0.2, -0.48), color: "#151515" },
      { geo: new THREE.BoxGeometry(0.36, 0.05, 0.12).translate(0, 0.78, 0.62), color: "#222" },
      { geo: new THREE.BoxGeometry(0.12, 0.08, 0.06).translate(0, 0.62, 0.66), color: "#fff4cc" },
      { geo: new THREE.BoxGeometry(0.16, 0.08, 0.04).translate(0, 0.48, -0.58), color: "#ff3b30" },
    ]),
  )
}

export function makeScooter(color: number): THREE.Group {
  const g = new THREE.Group()
  const paint = sharedMat("paint", `#${color.toString(16).padStart(6, "0")}`, 0.38, 0.45)
  const body = new THREE.Mesh(sharedGeo("sco-body", () => new THREE.BoxGeometry(0.42, 0.28, 1.15)), paint)
  body.position.set(0, 0.42, 0.02)
  const front = new THREE.Mesh(sharedGeo("sco-front", () => new THREE.BoxGeometry(0.46, 0.46, 0.38)), paint)
  front.position.set(0, 0.58, 0.5)
  const seat = new THREE.Mesh(sharedGeo("sco-seat", () => new THREE.BoxGeometry(0.34, 0.1, 0.46)), sharedMat("seat", "#1c1c1c", 0.8, 0))
  seat.position.set(0, 0.66, -0.16)
  const wheel = sharedGeo("sco-wheel", () => new THREE.CylinderGeometry(0.2, 0.2, 0.08, 14))
  const rubber = sharedMat("rubber", "#161616", 0.7, 0.1)
  const w1 = new THREE.Mesh(wheel, rubber)
  const w2 = new THREE.Mesh(wheel, rubber)
  w1.rotation.z = Math.PI / 2
  w2.rotation.z = Math.PI / 2
  w1.position.set(0, 0.2, 0.52)
  w2.position.set(0, 0.2, -0.48)
  const bar = new THREE.Mesh(sharedGeo("sco-bar", () => new THREE.BoxGeometry(0.42, 0.05, 0.1)), sharedMat("bar", "#2a2a2a", 0.4, 0.6))
  bar.position.set(0, 0.86, 0.58)
  const lamp = new THREE.Mesh(
    sharedGeo("sco-lamp", () => new THREE.BoxGeometry(0.14, 0.08, 0.05)),
    new THREE.MeshStandardMaterial({ color: "#fff6d8", emissive: "#fff1c4", emissiveIntensity: 0.9 }),
  )
  lamp.position.set(0, 0.64, 0.7)
  const tail = new THREE.Mesh(
    sharedGeo("sco-tail", () => new THREE.BoxGeometry(0.16, 0.07, 0.04)),
    new THREE.MeshStandardMaterial({ color: "#ff3b30", emissive: "#ff2a22", emissiveIntensity: 0.7 }),
  )
  tail.position.set(0, 0.5, -0.56)
  g.add(body, front, seat, w1, w2, bar, lamp, tail)
  return g
}

export function makeCar(color: number): THREE.Group {
  const g = new THREE.Group()
  const paint = sharedMat("car", `#${color.toString(16).padStart(6, "0")}`, 0.32, 0.55)
  const body = new THREE.Mesh(sharedGeo("car-body", () => new THREE.BoxGeometry(1.72, 0.48, 4.15)), paint)
  body.position.set(0, 0.52, 0)
  const cabin = new THREE.Mesh(
    sharedGeo("car-cabin", () => new THREE.BoxGeometry(1.58, 0.52, 2.05)),
    sharedMat("glass", "#9ec9de", 0.12, 0.2),
  )
  cabin.position.set(0, 0.95, -0.15)
  const wheel = sharedGeo("car-wheel", () => new THREE.CylinderGeometry(0.32, 0.32, 0.18, 14))
  const rubber = sharedMat("rubber", "#161616", 0.7, 0.1)
  for (const [x, z] of [[-0.78, 1.25], [0.78, 1.25], [-0.78, -1.25], [0.78, -1.25]] as const) {
    const w = new THREE.Mesh(wheel, rubber)
    w.rotation.z = Math.PI / 2
    w.position.set(x, 0.32, z)
    g.add(w)
  }
  const lampMat = new THREE.MeshStandardMaterial({ color: "#fff6d8", emissive: "#fff1c4", emissiveIntensity: 0.85 })
  const tailMat = new THREE.MeshStandardMaterial({ color: "#ff3b30", emissive: "#ff2a22", emissiveIntensity: 0.65 })
  for (const x of [-0.55, 0.55]) {
    const lamp = new THREE.Mesh(sharedGeo("car-lamp", () => new THREE.BoxGeometry(0.28, 0.12, 0.06)), lampMat)
    lamp.position.set(x, 0.58, 2.08)
    const tail = new THREE.Mesh(sharedGeo("car-tail", () => new THREE.BoxGeometry(0.32, 0.1, 0.06)), tailMat)
    tail.position.set(x, 0.62, -2.08)
    g.add(lamp, tail)
  }
  g.add(body, cabin)
  return g
}

export function makePerson(color: string, withScooter: boolean, role = ""): THREE.Group {
  const g = new THREE.Group()
  const rig = new THREE.Group()
  rig.name = "rig"
  const skinHex = ["#f3c7a5", "#e0ad86", "#c68642", "#8d5524"][Math.floor(hash(color + role) * 4)]
  const skin = sharedMat("skin", skinHex, 0.62, 0)
  const cloth = sharedMat("cloth", color, 0.7, 0)
  const pantsHex = role === "警察" ? "#14283f" : hash(color + ":pants") > 0.5 ? "#2c3444" : "#3d4e6a"
  const pants = sharedMat("pants", pantsHex, 0.8, 0)
  const shoes = sharedMat("shoes", "#1a1a1a", 0.55, 0.1)
  const hairHex = hash(color + ":hair") > 0.82 ? "#d8d2cc" : hash(color + ":hair") > 0.5 ? "#3a2a22" : "#1a120e"
  const hair = sharedMat("hair", hairHex, 0.65, 0.05)

  const legGeo = sharedGeo("leg", () => new THREE.CapsuleGeometry(0.07, 0.36, 3, 6).translate(0, -0.26, 0))
  const shoeGeo = sharedGeo("shoe", () => new THREE.BoxGeometry(0.12, 0.06, 0.22).translate(0, -0.5, 0.03))
  const armGeo = sharedGeo("arm", () => new THREE.CapsuleGeometry(0.055, 0.32, 3, 6).translate(0, -0.22, 0))
  for (const side of [-1, 1]) {
    const leg = new THREE.Group()
    leg.name = side < 0 ? "legL" : "legR"
    leg.position.set(side * 0.1, 0.86, 0)
    leg.add(new THREE.Mesh(legGeo, pants), new THREE.Mesh(shoeGeo, shoes))
    const arm = new THREE.Mesh(armGeo, cloth)
    arm.name = side < 0 ? "armL" : "armR"
    arm.position.set(side * 0.24, 1.28, 0)
    rig.add(leg, arm)
  }
  const torso = new THREE.Mesh(sharedGeo("torso", () => new THREE.BoxGeometry(0.4, 0.46, 0.22)), cloth)
  torso.position.y = 1.14
  torso.name = "torso"
  const head = new THREE.Mesh(sharedGeo("head", () => new THREE.SphereGeometry(0.13, 12, 10)), skin)
  head.position.y = 1.52
  head.name = "head"
  const hairMesh = new THREE.Mesh(sharedGeo("hair", () => new THREE.SphereGeometry(0.135, 12, 8).scale(1, 0.75, 1.05)), hair)
  hairMesh.position.y = 1.6
  rig.add(torso, head, hairMesh)
  if (role === "警察") {
    const cap = new THREE.Mesh(sharedGeo("cap", () => new THREE.CylinderGeometry(0.12, 0.14, 0.08, 10)), sharedMat("cap", "#123055", 0.5, 0.1))
    cap.position.y = 1.66
    rig.add(cap)
  }
  g.add(rig)
  if (withScooter) {
    const sco = makeScooter(0x2b3038)
    sco.name = "ride"
    sco.visible = false
    g.add(sco)
  }
  return g
}

export function posePerson(group: THREE.Object3D, t: number, moving: boolean, riding: boolean) {
  const rig = group.getObjectByName("rig")
  const legL = group.getObjectByName("legL")
  const legR = group.getObjectByName("legR")
  const armL = group.getObjectByName("armL")
  const armR = group.getObjectByName("armR")
  const ride = group.getObjectByName("ride")
  if (ride) ride.visible = riding
  if (rig) rig.position.y = riding ? 0.5 : 0
  const swing = moving && !riding ? Math.sin(t * 8) : 0
  if (legL) legL.rotation.x = riding ? 1.15 : swing * 0.75
  if (legR) legR.rotation.x = riding ? 1.15 : -swing * 0.75
  if (armL) armL.rotation.x = riding ? 0.5 : -swing * 0.55
  if (armR) armR.rotation.x = riding ? 0.5 : swing * 0.55
}
