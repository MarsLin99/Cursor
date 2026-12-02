import * as THREE from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js"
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
  const w = 512
  const h = 256
  return pair((g, glow) => {
    if (glow) {
      g.fillStyle = "#000"
      g.fillRect(0, 0, w, h)
    }
    if (kind === "curtain" || kind === "hotel") {
      if (!glow) {
        g.fillStyle = kind === "hotel" ? "#d5dee6" : "#9aa6b2"
        g.fillRect(0, 0, w, h)
        g.fillStyle = "#1b2834"
        g.fillRect(16, 28, 480, 196)
        g.strokeStyle = "#e7eef3"
        g.lineWidth = 6
        for (let x = 16; x <= 496; x += 80) {
          g.beginPath()
          g.moveTo(x, 28)
          g.lineTo(x, 224)
          g.stroke()
        }
        g.strokeStyle = "rgba(255,255,255,0.35)"
        g.lineWidth = 2
        g.beginPath()
        g.moveTo(16, 126)
        g.lineTo(496, 126)
        g.stroke()
        g.fillStyle = "rgba(255,255,255,0.18)"
        g.fillRect(28, 40, 36, 170)
      } else {
        g.fillStyle = "#d7e7ff"
        g.fillRect(24, 36, 464, 180)
      }
      return
    }
    const tile = kind === "green" ? ["#c9c6b4", "#d4d1bf", "#bfbca8"] : kind === "brick" ? ["#9a4e44", "#8d453c", "#a85a4e"] : kind === "colonial" ? ["#f3ead6", "#efe4cc", "#e7dcc2"] : ["#ead7b8", "#e4d0ae", "#f0dcc0"]
    const grout = kind === "brick" ? "#5c2e28" : kind === "colonial" ? "#d9d0bc" : "#cbb89a"
    if (!glow) {
      g.fillStyle = grout
      g.fillRect(0, 0, w, h)
      const tw = kind === "brick" ? 46 : 28
      const th = kind === "brick" ? 18 : 14
      for (let y = 1, row = 0; y < h; y += th, row++) {
        const shift = row % 2 === 0 ? 0 : tw / 2
        for (let x = -tw; x < w; x += tw) {
          g.fillStyle = tile[(row + Math.floor(x / tw)) % tile.length]
          g.fillRect(x + shift + 1, y, tw - 2, th - 2)
        }
      }
      g.fillStyle = "rgba(255,255,255,0.08)"
      g.fillRect(0, 0, w, 8)
    }
    for (let bay = 0; bay < 2; bay++) {
      const x = 48 + bay * 240
      const lit = bay === 0
      if (!glow) {
        g.fillStyle = "#f4f1ea"
        g.fillRect(x - 8, 36, 156, 168)
        g.fillStyle = "#8d949c"
        g.fillRect(x - 4, 40, 148, 156)
      }
      g.fillStyle = glow ? (lit ? "#ffbf80" : "#000") : lit ? "#243246" : "#121820"
      g.fillRect(x, 44, 140, 148)
      if (!glow) {
        g.strokeStyle = "#f7f4ee"
        g.lineWidth = 4
        g.strokeRect(x, 44, 140, 148)
        g.beginPath()
        g.moveTo(x + 70, 44)
        g.lineTo(x + 70, 192)
        g.moveTo(x, 118)
        g.lineTo(x + 140, 118)
        g.stroke()
        g.fillStyle = "rgba(255,255,255,0.22)"
        g.fillRect(x + 8, 52, 22, 90)
        if (kind === "tile" || kind === "green") {
          g.fillStyle = "#e7ebef"
          g.fillRect(x + 18, 198, 104, 36)
          g.fillStyle = "#9aa3aa"
          g.fillRect(x + 28, 206, 84, 10)
          g.fillStyle = "#6d757c"
          g.fillRect(x + 36, 216, 68, 8)
          g.strokeStyle = "#b7b1a6"
          g.lineWidth = 3
          g.strokeRect(x - 6, 228, 152, 22)
          for (let i = 0; i < 7; i++) {
            g.beginPath()
            g.moveTo(x - 2 + i * 22, 228)
            g.lineTo(x - 2 + i * 22, 250)
            g.stroke()
          }
        }
      }
    }
  }, w, h, true)
}

function shopMaps(kind: string) {
  const band =
    kind === "food" ? "#ff2d55" : kind === "night" ? "#ffd166" : kind === "teal" ? "#06d6a0" : kind === "pink" ? "#ff4d9e" : kind === "hotel" ? "#e0b76a" : kind === "brick" ? "#9a4036" : kind === "colonial" ? "#efe6d4" : "#3a86ff"
  return pair((g, glow) => {
    if (glow) {
      g.fillStyle = "#000"
      g.fillRect(0, 0, 256, 160)
      const grad = g.createLinearGradient(0, 0, 0, 48)
      grad.addColorStop(0, "#ffffff")
      grad.addColorStop(0.35, band)
      grad.addColorStop(1, "#000")
      g.fillStyle = grad
      g.fillRect(0, 0, 256, 48)
      g.fillStyle = "#ffd7a8"
      g.fillRect(28, 78, 52, 58)
      g.fillRect(96, 96, 34, 36)
      g.fillRect(176, 88, 44, 46)
      return
    }
    g.fillStyle = band
    g.fillRect(0, 0, 256, 48)
    g.fillStyle = "rgba(255,255,255,0.55)"
    g.fillRect(0, 0, 256, 8)
    g.fillStyle = "rgba(255,255,255,0.9)"
    g.fillRect(16, 16, 110, 16)
    g.fillRect(136, 16, 58, 16)
    g.fillStyle = "#0d141c"
    g.fillRect(0, 48, 256, 112)
    g.fillStyle = "#1a2430"
    g.fillRect(12, 60, 152, 86)
    g.strokeStyle = "#e8eef4"
    g.lineWidth = 4
    g.strokeRect(12, 60, 152, 86)
    g.beginPath()
    g.moveTo(88, 60)
    g.lineTo(88, 146)
    g.moveTo(12, 104)
    g.lineTo(164, 104)
    g.stroke()
    g.fillStyle = "rgba(180,220,255,0.35)"
    g.fillRect(20, 68, 28, 70)
    g.fillStyle = "#c8a36a"
    g.fillRect(176, 58, 66, 90)
    g.fillStyle = "#8d6b3a"
    g.fillRect(200, 98, 8, 40)
    g.fillStyle = "rgba(255,120,180,0.35)"
    g.fillRect(0, 148, 256, 12)
  }, 256, 160, true)
}

function paved(kind: "asphalt" | "walk" | "brick"): THREE.CanvasTexture {
  const c = document.createElement("canvas")
  c.width = 256
  c.height = 256
  const g = c.getContext("2d")!
  if (kind === "asphalt") {
    g.fillStyle = "#2a2e34"
    g.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 2800; i++) {
      const x = (i * 47) % 256
      const y = (i * 91) % 256
      const n = (Math.sin(i * 12.9898) * 43758.5453) % 1
      g.fillStyle = n > 0.55 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.12)"
      g.fillRect(x, y, 2, 2)
    }
    g.fillStyle = "rgba(180,200,220,0.08)"
    for (let i = 0; i < 8; i++) {
      g.beginPath()
      g.ellipse((i * 73) % 256, (i * 97) % 256, 28 + (i % 3) * 10, 12 + (i % 2) * 6, 0, 0, Math.PI * 2)
      g.fill()
    }
    g.strokeStyle = "rgba(0,0,0,0.3)"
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
  return sharedGeo("tree-trunk", () => new THREE.CylinderGeometry(0.12, 0.18, 2.2, 12).toNonIndexed())
}

function canopyGeo(): THREE.BufferGeometry {
  return sharedGeo("tree-canopy", () => new THREE.SphereGeometry(0.95, 20, 14).toNonIndexed())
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
  neonLights: THREE.PointLight[]
  wetMats: THREE.MeshStandardMaterial[]
}

export function buildDistrict(map: GameMap): District {
  const objects: THREE.Object3D[] = []
  const facadeMats: THREE.MeshStandardMaterial[] = []
  const neonLights: THREE.PointLight[] = []
  const wetMats: THREE.MeshStandardMaterial[] = []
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
  const asphaltMat = new THREE.MeshPhysicalMaterial({
    map: paved("asphalt"),
    color: "#3a4048",
    roughness: 0.22,
    metalness: 0.55,
    clearcoat: 1,
    clearcoatRoughness: 0.18,
    envMapIntensity: 1.35,
    side: THREE.DoubleSide,
  })
  const walkMat = new THREE.MeshStandardMaterial({ map: paved("walk"), roughness: 0.82, metalness: 0.08, envMapIntensity: 0.55, side: THREE.DoubleSide })
  const brickMat = new THREE.MeshStandardMaterial({ map: paved("brick"), roughness: 0.78, metalness: 0.12, envMapIntensity: 0.7, side: THREE.DoubleSide })
  const dashMat = new THREE.MeshStandardMaterial({ color: "#f2efe4", roughness: 0.45, metalness: 0.15, side: THREE.DoubleSide })
  const zebraMat = new THREE.MeshStandardMaterial({ color: "#f7f4ee", roughness: 0.4, metalness: 0.12, side: THREE.DoubleSide })
  wetMats.push(asphaltMat as unknown as THREE.MeshStandardMaterial, walkMat, brickMat)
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

  const puddleMat = new THREE.MeshPhysicalMaterial({
    color: "#6a7a88",
    roughness: 0.05,
    metalness: 0.95,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    envMapIntensity: 2.2,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
  })
  wetMats.push(puddleMat as unknown as THREE.MeshStandardMaterial)
  let puddleN = 0
  for (const road of map.roads) {
    if (puddleN >= 14) break
    if (!(road.kind === "pedestrian" || road.kind === "primary" || road.kind === "secondary")) continue
    if (road.pts.length < 2) continue
    const mid = road.pts[Math.floor(road.pts.length * (0.35 + (puddleN % 3) * 0.15)) % road.pts.length]
    const nxt = road.pts[Math.min(road.pts.length - 1, Math.floor(road.pts.length / 2) + 1)]
    const yaw = Math.atan2(nxt[0] - mid[0], nxt[1] - mid[1])
    const puddle = new THREE.Mesh(
      new THREE.CircleGeometry(1.1 + (puddleN % 4) * 0.45, 28),
      puddleMat,
    )
    puddle.rotation.x = -Math.PI / 2
    puddle.rotation.z = -yaw
    puddle.position.set(mid[0] + Math.sin(yaw) * ((puddleN % 3) - 1) * 1.2, 0.06, mid[1] + Math.cos(yaw) * ((puddleN % 3) - 1) * 0.4)
    objects.push(puddle)
    puddleN++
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
  const balconies = bucket()
  const rails = bucket()
  const acs = bucket()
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
    if ((look === "tile" || look === "green") && height > 8) {
      const floors = Math.min(4, Math.floor((height - 4.2) / 3.15))
      for (let e = 0; e < pts.length; e++) {
        const a = pts[e]
        const bpt = pts[(e + 1) % pts.length]
        const elen = Math.hypot(bpt[0] - a[0], bpt[1] - a[1])
        if (elen < 7) continue
        const [nx, nz] = outward({ ax: a[0], az: a[1], bx: bpt[0], bz: bpt[1] }, cx, cz)
        const dx = bpt[0] - a[0]
        const dz = bpt[1] - a[1]
        const yaw = Math.atan2(dx, dz)
        const bays = Math.min(4, Math.max(1, Math.floor(elen / 4.4)))
        for (let f = 0; f < floors; f++) {
          for (let i = 1; i <= bays; i++) {
            const t = i / (bays + 1)
            const x = a[0] + dx * t + nx * 0.55
            const z = a[1] + dz * t + nz * 0.55
            const y = 4.55 + f * 3.15
            pushBox(balconies, x, y, z, 1.7, 0.08, 0.8, yaw)
            pushBox(rails, x + nx * 0.36, y + 0.48, z + nz * 0.36, 1.65, 0.05, 0.04, yaw)
            pushBox(acs, x + nx * 0.15, y - 0.72, z + nz * 0.15, 0.72, 0.36, 0.36, yaw)
          }
        }
      }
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
  const balconyMesh = meshOf(balconies, sharedMat("balcony", "#d9d3c6", 0.78, 0.02))
  const railMesh = meshOf(rails, sharedMat("rail", "#8e969c", 0.4, 0.35))
  const acMesh = meshOf(acs, sharedMat("ac", "#e7ebef", 0.55, 0.08))
  for (const mesh of [tankMesh, columnMesh, slabMesh, awningMesh, balconyMesh, railMesh, acMesh]) if (mesh) objects.push(mesh)

  const neonStrips = bucket()
  const shopGlow = bucket()
  const neonPalette = ["#ff2d55", "#ffb703", "#3a86ff", "#06d6a0", "#e85aad", "#ff6b35"]
  let stripN = 0
  for (const b of map.buildings) {
    const pts = soften(b)
    if (!pts || pts.length < 3) continue
    const look = lookOf(b)
    if (look === "brick" || look === "colonial") continue
    const edge = longestEdge(pts)
    if (!edge || edge.len < 7) continue
    const [cx, cz] = centroid(pts)
    const [nx, nz] = outward(edge, cx, cz)
    const dx = edge.bx - edge.ax
    const dz = edge.bz - edge.az
    const yaw = Math.atan2(dx, dz)
    const mx = (edge.ax + edge.bx) / 2 + nx * 0.2
    const mz = (edge.az + edge.bz) / 2 + nz * 0.2
    pushBox(neonStrips, mx, 3.35, mz, Math.min(edge.len * 0.92, 16), 0.08, 0.12, yaw)
    pushBox(shopGlow, mx + nx * 0.55, 1.55, mz + nz * 0.55, Math.min(edge.len * 0.7, 10), 2.4, 0.08, yaw)
    if (stripN < 12) {
      const hue = neonPalette[stripN % neonPalette.length]
      const light = new THREE.PointLight(hue, 0, 14, 2)
      light.position.set(mx + nx * 0.8, 2.4, mz + nz * 0.8)
      neonLights.push(light)
      objects.push(light)
    }
    stripN++
  }
  const neonMesh = meshOf(
    neonStrips,
    new THREE.MeshStandardMaterial({
      color: "#ff4d88",
      emissive: "#ff2d55",
      emissiveIntensity: 2.4,
      roughness: 0.25,
      metalness: 0.1,
    }),
  )
  const glowMesh = meshOf(
    shopGlow,
    new THREE.MeshStandardMaterial({
      color: "#ffd7a8",
      emissive: "#ffbf80",
      emissiveIntensity: 1.6,
      roughness: 0.4,
      transparent: true,
      opacity: 0.85,
    }),
  )
  for (const mesh of [neonMesh, glowMesh]) if (mesh) objects.push(mesh)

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
    const hue = bannerColor[bannerN]
    const board = verticalNeon(bannerText[bannerN], hue)
    const mid = road.pts[Math.floor(road.pts.length / 2)]
    const nxt = road.pts[Math.min(road.pts.length - 1, Math.floor(road.pts.length / 2) + 1)]
    const yaw = Math.atan2(nxt[0] - mid[0], nxt[1] - mid[1])
    const nx = -Math.sin(yaw)
    const nz = -Math.cos(yaw)
    const bx = mid[0] + nx * road.width * 0.46
    const bz = mid[1] + nz * road.width * 0.46
    board.position.set(bx, 5.1, bz)
    board.lookAt(mid[0], 5.1, mid[1])
    objects.push(board)
    const glow = new THREE.PointLight(hue, 0, 16, 2)
    glow.position.set(bx, 4.2, bz)
    neonLights.push(glow)
    objects.push(glow)
    bannerN++
  }

  const clutter = bucket()
  const bins = bucket()
  let clutterN = 0
  for (const road of map.roads) {
    if (road.kind === "service" || road.pts.length < 2) continue
    for (let i = 0; i < road.pts.length - 1 && clutterN < 40; i++) {
      const a = road.pts[i]
      const b = road.pts[i + 1]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (len < 16) continue
      const dx = (b[0] - a[0]) / len
      const dz = (b[1] - a[1]) / len
      const nx = -dz
      const nz = dx
      const side = road.width * 0.46
      const x = a[0] + dx * len * 0.6 + nx * side
      const z = a[1] + dz * len * 0.6 + nz * side
      if (clutterN % 2 === 0) {
        pushBox(bins, x, 0.42, z, 0.42, 0.84, 0.42)
      } else {
        pushBox(clutter, x, 0.35, z, 0.18, 0.7, 0.18)
        pushBox(clutter, x, 0.78, z, 0.55, 0.05, 0.55)
      }
      clutterN++
    }
  }
  const binMesh = meshOf(bins, sharedMat("bin", "#2f6a48", 0.55, 0.15))
  const clutterMesh = meshOf(clutter, sharedMat("bollard", "#cfd3d8", 0.4, 0.35))
  for (const mesh of [binMesh, clutterMesh]) if (mesh) objects.push(mesh)

  const skies = { day: skyTex("day"), dusk: skyTex("dusk"), night: skyTex("night") }
  const sky = new THREE.Mesh(new THREE.SphereGeometry(420, 24, 16), new THREE.MeshBasicMaterial({ map: skies.night, side: THREE.BackSide, depthWrite: false }))
  objects.push(sky)

  return { objects, facadeMats, sky, skies, lamps: lights, neonLights, wetMats }
}

function parkedScooters(map: GameMap): THREE.InstancedMesh | null {
  const geo = scooterGeometry()
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.28,
    metalness: 0.45,
    envMapIntensity: 1.1,
  })
  const spots: { x: number; z: number; yaw: number }[] = []
  for (const road of map.roads) {
    if (road.kind === "primary") continue
    for (let i = 0; i < road.pts.length - 1 && spots.length < 90; i++) {
      const a = road.pts[i]
      const b = road.pts[i + 1]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (len < 12) continue
      const dx = (b[0] - a[0]) / len
      const dz = (b[1] - a[1]) / len
      const nx = -dz
      const nz = dx
      const yaw = Math.atan2(dx, dz)
      const row = Math.min(5, Math.floor(len / 2.2))
      for (let r = 0; r < row && spots.length < 90; r++) {
        const t = (r + 0.8) / (row + 1)
        const x = a[0] + dx * len * t + nx * road.width * 0.36
        const z = a[1] + dz * len * t + nz * road.width * 0.36
        spots.push({ x, z, yaw: yaw + Math.PI / 2 })
      }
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
    const geo = part.geo.index ? part.geo.toNonIndexed() : part.geo.clone()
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

type ScooterSlot = "paint" | "dark" | "metal" | "lamp" | "tail"

function scooterBits(): { geo: THREE.BufferGeometry; slot: ScooterSlot }[] {
  const wheel = () => new THREE.TorusGeometry(0.3, 0.07, 16, 40).rotateY(Math.PI / 2)
  const rim = () => new THREE.CylinderGeometry(0.18, 0.18, 0.05, 24).rotateZ(Math.PI / 2)
  const panel = (w: number, h: number, d: number, r: number, x: number, y: number, z: number) =>
    new RoundedBoxGeometry(w, h, d, 4, r).translate(x, y, z)
  return [
    { geo: sharedGeo("sw-rear", () => wheel().translate(0, 0.3, -0.58)), slot: "dark" },
    { geo: sharedGeo("sw-front", () => wheel().translate(0, 0.3, 0.74)), slot: "dark" },
    { geo: sharedGeo("sr-rear", () => rim().translate(0, 0.3, -0.58)), slot: "metal" },
    { geo: sharedGeo("sr-front", () => rim().translate(0, 0.3, 0.74)), slot: "metal" },
    { geo: sharedGeo("s-deck", () => panel(0.36, 0.08, 0.7, 0.03, 0, 0.4, 0.06)), slot: "paint" },
    { geo: sharedGeo("s-tail", () => panel(0.5, 0.38, 0.7, 0.14, 0, 0.58, -0.38)), slot: "paint" },
    { geo: sharedGeo("s-side-l", () => panel(0.06, 0.16, 0.55, 0.02, -0.2, 0.48, 0.02)), slot: "paint" },
    { geo: sharedGeo("s-side-r", () => panel(0.06, 0.16, 0.55, 0.02, 0.2, 0.48, 0.02)), slot: "paint" },
    { geo: sharedGeo("s-cowl", () => panel(0.48, 0.7, 0.32, 0.12, 0, 0.74, 0.5)), slot: "paint" },
    { geo: sharedGeo("s-fender", () => new THREE.SphereGeometry(0.28, 20, 14).scale(0.85, 0.42, 1.15).translate(0, 0.5, 0.74)), slot: "paint" },
    { geo: sharedGeo("s-seat", () => panel(0.32, 0.1, 0.62, 0.045, 0, 0.82, -0.2)), slot: "dark" },
    { geo: sharedGeo("s-fork", () => new THREE.CylinderGeometry(0.028, 0.032, 0.62, 12).rotateX(0.28).translate(0, 0.72, 0.62)), slot: "metal" },
    { geo: sharedGeo("s-stem", () => new THREE.CylinderGeometry(0.022, 0.022, 0.22, 8).translate(0, 1.02, 0.5)), slot: "metal" },
    { geo: sharedGeo("s-bar", () => new THREE.CylinderGeometry(0.018, 0.018, 0.62, 10).rotateZ(Math.PI / 2).translate(0, 1.12, 0.48)), slot: "metal" },
    { geo: sharedGeo("s-grip-l", () => new THREE.CylinderGeometry(0.026, 0.026, 0.12, 10).rotateZ(Math.PI / 2).translate(-0.34, 1.12, 0.48)), slot: "dark" },
    { geo: sharedGeo("s-grip-r", () => new THREE.CylinderGeometry(0.026, 0.026, 0.12, 10).rotateZ(Math.PI / 2).translate(0.34, 1.12, 0.48)), slot: "dark" },
    { geo: sharedGeo("s-mirror-l", () => new THREE.SphereGeometry(0.04, 12, 10).scale(1.6, 0.65, 0.7).translate(-0.4, 1.2, 0.52)), slot: "metal" },
    { geo: sharedGeo("s-mirror-r", () => new THREE.SphereGeometry(0.04, 12, 10).scale(1.6, 0.65, 0.7).translate(0.4, 1.2, 0.52)), slot: "metal" },
    { geo: sharedGeo("s-lamp", () => new THREE.SphereGeometry(0.08, 16, 12).scale(1.5, 0.75, 0.45).translate(0, 0.62, 0.66)), slot: "lamp" },
    { geo: sharedGeo("s-tail-l", () => new RoundedBoxGeometry(0.08, 0.05, 0.03, 2, 0.012).translate(-0.14, 0.62, -0.74)), slot: "tail" },
    { geo: sharedGeo("s-tail-r", () => new RoundedBoxGeometry(0.08, 0.05, 0.03, 2, 0.012).translate(0.14, 0.62, -0.74)), slot: "tail" },
    { geo: sharedGeo("s-plate", () => new RoundedBoxGeometry(0.18, 0.1, 0.02, 2, 0.008).translate(0, 0.46, -0.74)), slot: "metal" },
  ]
}

function scooterGeometry(): THREE.BufferGeometry {
  return sharedGeo("scooter-baked-v2", () => {
    const colors: Record<ScooterSlot, string> = { paint: "#f2f2f4", dark: "#1a1a1a", metal: "#c8ccd1", lamp: "#fff6d0", tail: "#ff3b30" }
    return paintMerge(scooterBits().map((bit) => ({ geo: bit.geo, color: colors[bit.slot] })))
  })
}

export function makeScooter(color: number): THREE.Group {
  const g = new THREE.Group()
  const hex = `#${color.toString(16).padStart(6, "0")}`
  const paint = new THREE.MeshPhysicalMaterial({
    color: hex,
    roughness: 0.22,
    metalness: 0.55,
    clearcoat: 1,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.2,
  })
  const mats: Record<ScooterSlot, THREE.Material> = {
    paint,
    dark: sharedMat("seat", "#171717", 0.72, 0.05),
    metal: sharedMat("chrome", "#d5d8dc", 0.18, 0.92),
    lamp: new THREE.MeshStandardMaterial({ color: "#fff6d8", emissive: "#fff1c4", emissiveIntensity: 1.6 }),
    tail: new THREE.MeshStandardMaterial({ color: "#ff3b30", emissive: "#ff2a22", emissiveIntensity: 1.2 }),
  }
  for (const bit of scooterBits()) g.add(new THREE.Mesh(bit.geo, mats[bit.slot]))
  return g
}

export function makeCar(color: number): THREE.Group {
  const g = new THREE.Group()
  const hex = `#${color.toString(16).padStart(6, "0")}`
  const paint = new THREE.MeshPhysicalMaterial({
    color: hex,
    roughness: 0.16,
    metalness: 0.72,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.4,
  })
  const glass = new THREE.MeshPhysicalMaterial({
    color: "#9ec9de",
    roughness: 0.05,
    metalness: 0.1,
    transmission: 0.35,
    transparent: true,
    opacity: 0.85,
    envMapIntensity: 1.2,
  })
  const rubber = sharedMat("rubber", "#141414", 0.7, 0.05)
  const chrome = sharedMat("chrome", "#d5d8dc", 0.18, 0.92)
  const body = new THREE.Mesh(sharedGeo("car-body", () => new RoundedBoxGeometry(1.78, 0.52, 4.25, 5, 0.16)), paint)
  body.position.set(0, 0.58, 0)
  const cabin = new THREE.Mesh(sharedGeo("car-cabin", () => new RoundedBoxGeometry(1.58, 0.5, 1.85, 4, 0.12)), glass)
  cabin.position.set(0, 1.02, -0.18)
  const bumperF = new THREE.Mesh(sharedGeo("car-bump-f", () => new RoundedBoxGeometry(1.7, 0.16, 0.12, 3, 0.04)), paint)
  bumperF.position.set(0, 0.4, 2.12)
  const bumperR = new THREE.Mesh(sharedGeo("car-bump-r", () => new RoundedBoxGeometry(1.7, 0.16, 0.12, 3, 0.04)), paint)
  bumperR.position.set(0, 0.4, -2.12)
  g.add(body, cabin, bumperF, bumperR)
  const tire = sharedGeo("car-tire", () => new THREE.TorusGeometry(0.34, 0.09, 14, 28).rotateY(Math.PI / 2))
  const rim = sharedGeo("car-rim", () => new THREE.CylinderGeometry(0.2, 0.2, 0.08, 20).rotateZ(Math.PI / 2))
  for (const [x, z] of [[-0.82, 1.32], [0.82, 1.32], [-0.82, -1.32], [0.82, -1.32]] as const) {
    const w = new THREE.Mesh(tire, rubber)
    const hub = new THREE.Mesh(rim, chrome)
    w.position.set(x, 0.34, z)
    hub.position.set(x, 0.34, z)
    g.add(w, hub)
  }
  const lampMat = new THREE.MeshStandardMaterial({ color: "#fff6d8", emissive: "#fff1c4", emissiveIntensity: 1 })
  const tailMat = new THREE.MeshStandardMaterial({ color: "#ff3b30", emissive: "#ff2a22", emissiveIntensity: 0.8 })
  const lampGeo = sharedGeo("car-lamp", () => new THREE.SphereGeometry(0.09, 16, 12).scale(1.6, 0.7, 0.45))
  const tailGeo = sharedGeo("car-tail", () => new THREE.SphereGeometry(0.07, 12, 10).scale(1.8, 0.7, 0.4))
  for (const x of [-0.55, 0.55]) {
    const lamp = new THREE.Mesh(lampGeo, lampMat)
    lamp.position.set(x, 0.62, 2.12)
    const tail = new THREE.Mesh(tailGeo, tailMat)
    tail.position.set(x, 0.66, -2.12)
    g.add(lamp, tail)
  }
  return g
}

export function makePerson(color: string, withScooter: boolean, role = ""): THREE.Group {
  const g = new THREE.Group()
  const rig = new THREE.Group()
  rig.name = "rig"
  const skinHex = ["#f3c7a5", "#e0ad86", "#c68642", "#8d5524"][Math.floor(hash(color + role) * 4)]
  const skin = sharedMat("skin", skinHex, 0.55, 0)
  const cloth = sharedMat("cloth", color, 0.72, 0.02)
  const pantsHex = role === "警察" ? "#14283f" : hash(color + ":pants") > 0.5 ? "#2c3444" : "#3d4e6a"
  const pants = sharedMat("pants", pantsHex, 0.78, 0)
  const shoes = sharedMat("shoes", "#1a1a1a", 0.45, 0.15)
  const hairHex = hash(color + ":hair") > 0.82 ? "#d8d2cc" : hash(color + ":hair") > 0.5 ? "#3a2a22" : "#1a120e"
  const hairMat = sharedMat("hair", hairHex, 0.45, 0.08)
  const eyeWhite = sharedMat("eye", "#f7f4ef", 0.3, 0)
  const pupil = sharedMat("pupil", "#1a120e", 0.4, 0)

  const thighGeo = sharedGeo("thigh", () => new THREE.CapsuleGeometry(0.075, 0.28, 6, 16).translate(0, -0.2, 0))
  const shinGeo = sharedGeo("shin", () => new THREE.CapsuleGeometry(0.06, 0.26, 6, 16).translate(0, -0.18, 0))
  const shoeGeo = sharedGeo("shoe", () => new RoundedBoxGeometry(0.12, 0.07, 0.24, 2, 0.02).translate(0, -0.36, 0.04))
  const upperGeo = sharedGeo("upper-arm", () => new THREE.CapsuleGeometry(0.05, 0.22, 5, 14).translate(0, -0.16, 0))
  const foreGeo = sharedGeo("fore-arm", () => new THREE.CapsuleGeometry(0.042, 0.2, 5, 14).translate(0, -0.14, 0))
  const handGeo = sharedGeo("hand", () => new THREE.SphereGeometry(0.045, 12, 10))

  for (const side of [-1, 1]) {
    const leg = new THREE.Group()
    leg.name = side < 0 ? "legL" : "legR"
    leg.position.set(side * 0.12, 0.92, 0)
    leg.add(new THREE.Mesh(thighGeo, pants))
    const shin = new THREE.Group()
    shin.name = side < 0 ? "shinL" : "shinR"
    shin.position.set(0, -0.4, 0)
    shin.add(new THREE.Mesh(shinGeo, pants))
    shin.add(new THREE.Mesh(shoeGeo, shoes))
    leg.add(shin)

    const arm = new THREE.Group()
    arm.name = side < 0 ? "armL" : "armR"
    arm.position.set(side * 0.28, 1.36, 0)
    arm.add(new THREE.Mesh(upperGeo, cloth))
    const fore = new THREE.Group()
    fore.name = side < 0 ? "foreL" : "foreR"
    fore.position.set(0, -0.32, 0)
    fore.add(new THREE.Mesh(foreGeo, skin))
    const hand = new THREE.Mesh(handGeo, skin)
    hand.position.set(0, -0.28, 0)
    fore.add(hand)
    arm.add(fore)
    rig.add(leg, arm)
  }

  const hips = new THREE.Mesh(sharedGeo("hips", () => new THREE.SphereGeometry(0.13, 18, 14).scale(1.55, 0.75, 1.05)), pants)
  hips.position.y = 0.9
  const torso = new THREE.Mesh(sharedGeo("torso", () => new THREE.CapsuleGeometry(0.15, 0.32, 8, 20)), cloth)
  torso.position.y = 1.16
  const jacket = new THREE.Mesh(sharedGeo("jacket", () => new THREE.CapsuleGeometry(0.17, 0.28, 8, 20)), cloth)
  jacket.position.y = 1.14
  const collar = new THREE.Mesh(sharedGeo("collar", () => new RoundedBoxGeometry(0.28, 0.06, 0.18, 2, 0.02)), cloth)
  collar.position.set(0, 1.4, 0.05)
  const shoulder = new THREE.Mesh(sharedGeo("shoulder", () => new THREE.CapsuleGeometry(0.08, 0.38, 6, 14).rotateZ(Math.PI / 2)), cloth)
  shoulder.position.y = 1.36
  const neck = new THREE.Mesh(sharedGeo("neck", () => new THREE.CylinderGeometry(0.055, 0.065, 0.1, 12)), skin)
  neck.position.y = 1.44
  const headPivot = new THREE.Group()
  headPivot.position.y = 1.52
  headPivot.name = "head"
  const skull = new THREE.Mesh(sharedGeo("skull", () => new THREE.SphereGeometry(0.125, 32, 24)), skin)
  const hairMesh = new THREE.Mesh(sharedGeo("hair", () => new THREE.SphereGeometry(0.138, 24, 18).scale(1.08, 0.95, 1.12)), hairMat)
  hairMesh.position.set(0, 0.045, -0.01)
  const bang = new THREE.Mesh(sharedGeo("bang", () => new THREE.SphereGeometry(0.09, 16, 12).scale(1.3, 0.55, 0.7)), hairMat)
  bang.position.set(0, 0.06, 0.07)
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(sharedGeo("ear", () => new THREE.SphereGeometry(0.03, 10, 8).scale(0.55, 1, 0.7)), skin)
    ear.position.set(side * 0.12, 0, 0)
    const white = new THREE.Mesh(sharedGeo("eye-w", () => new THREE.SphereGeometry(0.022, 10, 8)), eyeWhite)
    white.position.set(side * 0.04, 0.01, 0.11)
    const dot = new THREE.Mesh(sharedGeo("eye-d", () => new THREE.SphereGeometry(0.01, 8, 6)), pupil)
    dot.position.set(side * 0.04, 0.01, 0.125)
    headPivot.add(ear, white, dot)
  }
  const nose = new THREE.Mesh(sharedGeo("nose", () => new THREE.SphereGeometry(0.018, 8, 6).scale(0.8, 1.1, 1.2)), skin)
  nose.position.set(0, -0.02, 0.12)
  const lip = new THREE.Mesh(sharedGeo("lip", () => new THREE.SphereGeometry(0.03, 8, 6).scale(1.4, 0.35, 0.7)), sharedMat("lip", "#c47a72", 0.45, 0))
  lip.position.set(0, -0.055, 0.11)
  headPivot.add(skull, hairMesh, bang, nose, lip)
  if (hash(color + ":long") > 0.62) {
    const long = new THREE.Mesh(sharedGeo("long-hair", () => new THREE.CapsuleGeometry(0.11, 0.18, 4, 12)), hairMat)
    long.position.set(0, -0.08, -0.04)
    headPivot.add(long)
  }
  if (role === "警察") {
    const cap = new THREE.Mesh(sharedGeo("cap", () => new THREE.CylinderGeometry(0.11, 0.13, 0.07, 16)), sharedMat("cap", "#123055", 0.45, 0.1))
    cap.position.y = 0.12
    const brim = new THREE.Mesh(sharedGeo("brim", () => new RoundedBoxGeometry(0.16, 0.015, 0.1, 2, 0.005)), sharedMat("cap", "#123055", 0.45, 0.1))
    brim.position.set(0, 0.09, 0.08)
    headPivot.add(cap, brim)
  }
  rig.add(hips, torso, jacket, collar, shoulder, neck, headPivot)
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
  const shinL = group.getObjectByName("shinL")
  const shinR = group.getObjectByName("shinR")
  const foreL = group.getObjectByName("foreL")
  const foreR = group.getObjectByName("foreR")
  const ride = group.getObjectByName("ride")
  if (ride) ride.visible = riding
  if (rig) rig.position.y = riding ? 0.06 : 0
  const swing = moving && !riding ? Math.sin(t * 8) : 0
  if (legL) legL.rotation.x = riding ? 1.25 : swing * 0.7
  if (legR) legR.rotation.x = riding ? 1.25 : -swing * 0.7
  if (shinL) shinL.rotation.x = riding ? -1.45 : Math.max(0, -swing) * 0.85
  if (shinR) shinR.rotation.x = riding ? -1.45 : Math.max(0, swing) * 0.85
  if (armL) armL.rotation.x = riding ? 0.35 : -swing * 0.55
  if (armR) armR.rotation.x = riding ? 0.35 : swing * 0.55
  if (foreL) foreL.rotation.x = riding ? -0.8 : -0.25
  if (foreR) foreR.rotation.x = riding ? -0.8 : -0.25
}
