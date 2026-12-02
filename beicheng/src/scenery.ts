import * as THREE from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import { cloneSkinned, cloneStatic, pbrSurface, type AssetBank } from "./assets"
import type { KnockProp, StaticCircle } from "./physics"
import type { GameMap } from "./types"
import { hash } from "./types"

export interface CullEntry {
  obj: THREE.Object3D
  x: number
  z: number
  maxDist: number
}

export interface District {
  objects: THREE.Object3D[]
  wetMats: THREE.MeshStandardMaterial[]
  lamps: THREE.PointLight[]
  signMats: THREE.MeshStandardMaterial[]
  windowMats: THREE.MeshStandardMaterial[]
  staticCircles: StaticCircle[]
  knockProps: KnockProp[]
  propMeshes: Map<string, THREE.Object3D>
  cullables: CullEntry[]
}

export interface VehicleRig {
  root: THREE.Group
  body: THREE.Group
  kind: "car" | "scooter"
  wheels: THREE.Object3D[]
  steerNodes: THREE.Object3D[]
  fork: THREE.Object3D | null
  headlightMats: THREE.MeshStandardMaterial[]
  brakeMats: THREE.MeshStandardMaterial[]
  headlightBeam: THREE.SpotLight | null
}

export interface PersonRig {
  group: THREE.Group
  mixer: THREE.AnimationMixer
  idleAction: THREE.AnimationAction | null
  walkAction: THREE.AnimationAction | null
  active: "idle" | "walk"
  walkWeight: number
  visualYaw: number
  bones: {
    hips?: THREE.Object3D
    spine?: THREE.Object3D
    thighL?: THREE.Object3D
    thighR?: THREE.Object3D
    calfL?: THREE.Object3D
    calfR?: THREE.Object3D
    upperL?: THREE.Object3D
    upperR?: THREE.Object3D
    foreL?: THREE.Object3D
    foreR?: THREE.Object3D
  }
  restY: number
  ride: VehicleRig | null
}

interface Bucket {
  pos: number[]
  nrm: number[]
  uv: number[]
}

function bucket(): Bucket {
  return { pos: [], nrm: [], uv: [] }
}

function pushQuad(
  b: Bucket,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
  dx: number,
  dy: number,
  dz: number,
  u0 = 0,
  v0 = 0,
  u1 = 1,
  v1 = 1,
) {
  const e1x = bx - ax
  const e1y = by - ay
  const e1z = bz - az
  const e2x = cx - ax
  const e2y = cy - ay
  const e2z = cz - az
  let nx = e1y * e2z - e1z * e2y
  let ny = e1z * e2x - e1x * e2z
  let nz = e1x * e2y - e1y * e2x
  const nl = Math.hypot(nx, ny, nz) || 1
  nx /= nl
  ny /= nl
  nz /= nl
  const verts: [number, number, number, number, number][] = [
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

function meshOf(b: Bucket, material: THREE.Material, cast = false, receive = true): THREE.Mesh | null {
  if (b.pos.length < 9) return null
  const geo = new THREE.BufferGeometry()
  geo.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3))
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(b.nrm, 3))
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(b.uv, 2))
  const m = new THREE.Mesh(geo, material)
  m.castShadow = cast
  m.receiveShadow = receive
  return m
}

function ribbon(b: Bucket, pts: [number, number][], width: number, y: number, tileSize = 4) {
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0]
    const az = pts[i][1]
    const bx = pts[i + 1][0]
    const bz = pts[i + 1][1]
    const len = Math.hypot(bx - ax, bz - az) || 1
    const nx = (-(bz - az) / len) * width * 0.5
    const nz = ((bx - ax) / len) * width * 0.5
    const x0 = ax + nx
    const z0 = az + nz
    const x1 = ax - nx
    const z1 = az - nz
    const x2 = bx - nx
    const z2 = bz - nz
    const x3 = bx + nx
    const z3 = bz + nz
    const verts: [number, number, number, number, number][] = [
      [x0, y, z0, x0 / tileSize, z0 / tileSize],
      [x2, y, z2, x2 / tileSize, z2 / tileSize],
      [x1, y, z1, x1 / tileSize, z1 / tileSize],
      [x0, y, z0, x0 / tileSize, z0 / tileSize],
      [x3, y, z3, x3 / tileSize, z3 / tileSize],
      [x2, y, z2, x2 / tileSize, z2 / tileSize],
    ]
    for (const v of verts) {
      b.pos.push(v[0], v[1], v[2])
      b.nrm.push(0, 1, 0)
      b.uv.push(v[3], v[4])
    }
  }
}

function canvasTex(c: HTMLCanvasElement, repeat = false, srgb = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  tex.anisotropy = 8
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping
    tex.wrapT = THREE.RepeatWrapping
  }
  return tex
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

function orientedBox(pts: [number, number][]) {
  const edge = longestEdge(pts)
  if (!edge || edge.len < 1) return null
  const tx = (edge.bx - edge.ax) / edge.len
  const tz = (edge.bz - edge.az) / edge.len
  const nx = -tz
  const nz = tx
  let minU = Infinity
  let maxU = -Infinity
  let minV = Infinity
  let maxV = -Infinity
  for (const p of pts) {
    const u = p[0] * tx + p[1] * tz
    const v = p[0] * nx + p[1] * nz
    if (u < minU) minU = u
    if (u > maxU) maxU = u
    if (v < minV) minV = v
    if (v > maxV) maxV = v
  }
  const cu = (minU + maxU) * 0.5
  const cv = (minV + maxV) * 0.5
  const ox = tx * cu + nx * cv
  const oz = tz * cu + nz * cv
  return {
    ox,
    oz,
    width: maxU - minU,
    depth: maxV - minV,
    tx,
    tz,
    nx,
    nz,
    yaw: Math.atan2(nx, nz),
    edge,
  }
}

function nearestRoad(map: GameMap, x: number, z: number): { px: number; pz: number; yaw: number; dist: number } | null {
  let best: { px: number; pz: number; yaw: number; dist: number } | null = null
  for (const r of map.roads) {
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i]
      const b = r.pts[i + 1]
      const dx = b[0] - a[0]
      const dz = b[1] - a[1]
      const l2 = dx * dx + dz * dz || 1
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2))
      const px = a[0] + dx * t
      const pz = a[1] + dz * t
      const d = Math.hypot(x - px, z - pz)
      if (!best || d < best.dist) {
        best = { px, pz, yaw: Math.atan2(dx, dz), dist: d }
      }
    }
  }
  return best
}

function signedArea(pts: [number, number][]): number {
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    a += p[0] * q[1] - q[0] * p[1]
  }
  return a * 0.5
}

function addPolyWalls(b: Bucket, pts: [number, number][], y0: number, y1: number, tileW = 6.4, tileH = 3.2) {
  if (y1 <= y0 + 0.05) return
  const ccw = signedArea(pts) > 0
  const vRepeat = (y1 - y0) / tileH
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    const a = ccw ? p : q
    const c = ccw ? q : p
    const len = Math.hypot(c[0] - a[0], c[1] - a[1])
    if (len < 0.25) continue
    pushQuad(b, a[0], y0, a[1], c[0], y0, c[1], c[0], y1, c[1], a[0], y1, a[1], 0, 0, len / tileW, vRepeat)
  }
}

function roofMesh(pts: [number, number][], y: number, mat: THREE.Material): THREE.Mesh | null {
  if (pts.length < 3) return null
  const shape = new THREE.Shape()
  pts.forEach((p, i) => (i ? shape.lineTo(p[0], -p[1]) : shape.moveTo(p[0], -p[1])))
  const geo = new THREE.ShapeGeometry(shape)
  geo.rotateX(-Math.PI / 2)
  geo.translate(0, y, 0)
  const m = new THREE.Mesh(geo, mat)
  m.receiveShadow = true
  return m
}

/**
 * 產生擬真臺北建築立面 PBR 材質（色彩 + 粗糙度 + 夜間室內透光自發光貼圖）
 * 風格：
 * - tile: 臺北經典丁掛磁磚／鐵窗／冷氣格柵公寓商住大樓
 * - glass: 西門町商業大樓（誠品／萬年／萬國／阿曼TiT）深色玻璃帷幕與石材腰帶
 * - redhouse: 西門紅樓（辰野式紅磚與乳白水平石材橫帶、圓拱窗）
 * - historic: 中山堂／臺北歷史公有建築（淺灰綠磁磚與高拱窗）
 * - shopfront: 臺北 1F 騎樓玻璃櫥窗、鋁門框與鐵捲門店面層
 */
function makeTaipeiFacadeMat(
  style: "tile" | "glass" | "redhouse" | "historic" | "shopfront",
  windowMats: THREE.MeshStandardMaterial[],
): THREE.MeshStandardMaterial {
  const w = 1024
  const h = 512
  const col = document.createElement("canvas")
  col.width = w
  col.height = h
  const c = col.getContext("2d")!

  const rough = document.createElement("canvas")
  rough.width = w
  rough.height = h
  const r = rough.getContext("2d")!

  const em = document.createElement("canvas")
  em.width = w
  em.height = h
  const e = em.getContext("2d")!
  e.fillStyle = "#000000"
  e.fillRect(0, 0, w, h)

  if (style === "shopfront") {
    // 臺北 1F 騎樓店面（2 個寬度單元，高 1 層樓 3.6m）
    c.fillStyle = "#34373c"
    c.fillRect(0, 0, w, h)
    r.fillStyle = "#c8c8c8"
    r.fillRect(0, 0, w, h)

    // 上方招牌橫樑與騎樓簷口
    c.fillStyle = "#262a30"
    c.fillRect(0, 0, w, 92)
    c.fillStyle = "#484d54"
    c.fillRect(0, 86, w, 12)

    // 騎樓柱子（左／中／右）
    const cols = [0, 486, 984]
    for (const cx of cols) {
      c.fillStyle = "#8a857c"
      c.fillRect(cx, 92, 40, h - 92)
      c.fillStyle = "#6c6860"
      c.fillRect(cx + 32, 92, 8, h - 92)
    }

    // 兩個店面開間（左側玻璃櫥窗店面、右側便利商店／拉門或局部鐵捲門）
    const bays = [
      { x: 48, w: 430, shutter: false, warm: "#ffdfa8" },
      { x: 534, w: 442, shutter: false, warm: "#e6f0ff" },
    ]
    bays.forEach((bay, bi) => {
      // 深色鋁框
      c.fillStyle = "#1d2025"
      c.fillRect(bay.x, 108, bay.w, h - 130)
      if (bay.shutter) {
        c.fillStyle = "#767b82"
        c.fillRect(bay.x + 10, 118, bay.w - 20, h - 140)
        for (let y = 126; y < h - 22; y += 16) {
          c.fillStyle = "rgba(0,0,0,0.22)"
          c.fillRect(bay.x + 10, y, bay.w - 20, 3)
        }
      } else {
        // 玻璃櫥窗與室內貨架／燈管景深
        const panes = 3
        const pw = (bay.w - 32) / panes
        for (let p = 0; p < panes; p++) {
          const px = bay.x + 12 + p * (pw + 4)
          const py = 122
          const ph = h - 156
          const grad = c.createLinearGradient(px, py, px, py + ph)
          grad.addColorStop(0, bi === 0 ? "#4c4034" : "#38444e")
          grad.addColorStop(0.55, bi === 0 ? "#2e2720" : "#252f38")
          grad.addColorStop(1, "#1a1c20")
          c.fillStyle = grad
          c.fillRect(px, py, pw, ph)

          // 室內天花日光燈與商品層架剪影
          c.fillStyle = bay.warm
          c.fillRect(px + 14, py + 12, pw - 28, 10)
          c.fillStyle = "rgba(255,240,210,0.28)"
          for (let sy = py + 76; sy < py + ph - 36; sy += 46) {
            c.fillRect(px + 10, sy, pw - 20, 14)
          }
          // 玻璃斜向反光
          c.fillStyle = "rgba(210,230,250,0.12)"
          c.beginPath()
          c.moveTo(px, py)
          c.lineTo(px + pw * 0.45, py)
          c.lineTo(px + pw * 0.15, py + ph)
          c.lineTo(px, py + ph)
          c.closePath()
          c.fill()

          // 低粗糙度玻璃反光
          r.fillStyle = "#222222"
          r.fillRect(px, py, pw, ph)

          // 夜間室內透光
          const eg = e.createLinearGradient(px, py, px, py + ph)
          eg.addColorStop(0, bay.warm)
          eg.addColorStop(0.45, bi === 0 ? "#b88a56" : "#89a8c8")
          eg.addColorStop(1, "#2a241e")
          e.fillStyle = eg
          e.fillRect(px + 4, py + 4, pw - 8, ph - 8)
        }
      }
      // 店面燈帶
      c.fillStyle = bi === 0 ? "#e6d8be" : "#d8e6f2"
      c.fillRect(bay.x + 8, 22, bay.w - 16, 46)
      e.fillStyle = bi === 0 ? "#ffd99a" : "#cce4ff"
      e.fillRect(bay.x + 8, 22, bay.w - 16, 46)
    })
  } else if (style === "redhouse") {
    // 西門紅樓：辰野式深紅磚牆 + 乳白水平石帶 + 羅馬圓拱窗
    c.fillStyle = "#7a3126"
    c.fillRect(0, 0, w, h)
    r.fillStyle = "#d8d8d8"
    r.fillRect(0, 0, w, h)

    // 細緻紅磚紋理
    for (let y = 0; y < h; y += 16) {
      const off = (Math.floor(y / 16) % 2) * 20
      for (let x = -20; x < w; x += 40) {
        const shade = ((x * 13 + y * 7) % 19) - 9
        c.fillStyle = `rgb(${124 + shade}, ${50 + Math.floor(shade * 0.4)}, ${39 + Math.floor(shade * 0.3)})`
        c.fillRect(x + off + 1, y + 1, 38, 14)
      }
    }
    // 辰野式乳白石材水平飾帶
    for (const bandY of [0, 128, 392, 476]) {
      c.fillStyle = "#d8cfc0"
      c.fillRect(0, bandY, w, bandY === 0 ? 28 : 22)
      c.fillStyle = "rgba(0,0,0,0.18)"
      c.fillRect(0, bandY + (bandY === 0 ? 28 : 22), w, 6)
    }
    // 4 扇羅馬圓拱窗（每層）
    for (let i = 0; i < 4; i++) {
      const wx = 58 + i * 246
      const wy = 186
      const ww = 128
      const wh = 192
      // 白色拱石外框
      c.fillStyle = "#d6ccbc"
      c.beginPath()
      c.arc(wx + ww / 2, wy + ww / 2, ww / 2 + 12, Math.PI, 0)
      c.lineTo(wx + ww + 12, wy + wh + 10)
      c.lineTo(wx - 12, wy + wh + 10)
      c.closePath()
      c.fill()
      // 拱窗玻璃
      c.fillStyle = "#26201c"
      c.beginPath()
      c.arc(wx + ww / 2, wy + ww / 2, ww / 2, Math.PI, 0)
      c.lineTo(wx + ww, wy + wh)
      c.lineTo(wx, wy + wh)
      c.closePath()
      c.fill()
      r.fillStyle = "#242424"
      r.fillRect(wx, wy + 18, ww, wh - 18)

      // 夜間暖黃拱窗光暈
      e.fillStyle = i % 2 === 0 ? "#ffcf82" : "#e8a85c"
      e.beginPath()
      e.arc(wx + ww / 2, wy + ww / 2, ww / 2 - 6, Math.PI, 0)
      e.lineTo(wx + ww - 6, wy + wh - 6)
      e.lineTo(wx + 6, wy + wh - 6)
      e.closePath()
      e.fill()

      // 木窗格十字框
      c.fillStyle = "#4d382c"
      c.fillRect(wx + ww / 2 - 4, wy, 8, wh)
      c.fillRect(wx, wy + ww / 2 + 24, ww, 7)
      c.fillRect(wx, wy + ww / 2 + 86, ww, 7)
      e.fillStyle = "#000000"
      e.fillRect(wx + ww / 2 - 4, wy, 8, wh)
      e.fillRect(wx, wy + ww / 2 + 24, ww, 7)
      e.fillRect(wx, wy + ww / 2 + 86, ww, 7)
    }
  } else if (style === "glass") {
    // 臺北西門商業大樓（深色玻璃帷幕 + 石材／金屬層間腰帶）
    c.fillStyle = "#484d55"
    c.fillRect(0, 0, w, h)
    r.fillStyle = "#8c8c8c"
    r.fillRect(0, 0, w, h)

    // 上下層間石材腰帶
    c.fillStyle = "#6e7278"
    c.fillRect(0, 0, w, 94)
    c.fillRect(0, h - 54, w, 54)
    c.fillStyle = "#353940"
    c.fillRect(0, 94, w, 10)

    const cols = 6
    const cw = w / cols
    for (let i = 0; i < cols; i++) {
      const x = i * cw + 8
      const pw = cw - 16
      const y = 108
      const ph = h - 168
      const g = c.createLinearGradient(x, y, x, y + ph)
      g.addColorStop(0, "#243242")
      g.addColorStop(0.5, "#1b2633")
      g.addColorStop(1, "#2a3848")
      c.fillStyle = g
      c.fillRect(x, y, pw, ph)
      // 玻璃反光
      r.fillStyle = "#181818"
      r.fillRect(x, y, pw, ph)
      // 細金屬直框
      c.fillStyle = "#525862"
      c.fillRect(x + pw / 2 - 2, y, 4, ph)
      // 部分樓層室內燈光亮起
      const lit = (i * 7 + 3) % 5 !== 0
      if (lit) {
        e.fillStyle = i % 3 === 0 ? "#ffe0a8" : "#d8e6f8"
        e.fillRect(x + 8, y + 18, pw - 16, ph - 48)
        e.fillStyle = "#000000"
        e.fillRect(x + pw / 2 - 3, y, 6, ph)
        // 百葉窗遮蔽條紋
        e.fillStyle = "rgba(0,0,0,0.45)"
        e.fillRect(x + 8, y + 18, pw - 16, (i % 2 === 0 ? 70 : 120))
      }
    }
  } else if (style === "historic") {
    // 中山堂／臺北歷史公共建築（淺灰綠十三溝面磚 + 高窄窗）
    c.fillStyle = "#a9ab9c"
    c.fillRect(0, 0, w, h)
    r.fillStyle = "#d0d0d0"
    r.fillRect(0, 0, w, h)

    for (let y = 0; y < h; y += 24) {
      c.fillStyle = "rgba(40,42,36,0.12)"
      c.fillRect(0, y, w, 2)
    }
    c.fillStyle = "#c9c6b6"
    c.fillRect(0, 0, w, 58)
    c.fillRect(0, h - 42, w, 42)

    for (let i = 0; i < 4; i++) {
      const wx = 66 + i * 246
      const wy = 98
      const ww = 122
      const wh = 310
      c.fillStyle = "#7a7c70"
      c.fillRect(wx - 10, wy - 10, ww + 20, wh + 20)
      c.fillStyle = "#22292d"
      c.fillRect(wx, wy, ww, wh)
      r.fillStyle = "#202020"
      r.fillRect(wx, wy, ww, wh)
      if (i % 2 === 0) {
        e.fillStyle = "#ffd99a"
        e.fillRect(wx + 8, wy + 12, ww - 16, wh - 24)
      }
      c.fillStyle = "#96988a"
      c.fillRect(wx + ww / 2 - 4, wy, 8, wh)
      c.fillRect(wx, wy + wh * 0.48, ww, 8)
      e.fillStyle = "#000000"
      e.fillRect(wx + ww / 2 - 4, wy, 8, wh)
      e.fillRect(wx, wy + wh * 0.48, ww, 8)
    }
  } else {
    // 臺北經典丁掛磁磚商住大樓（米灰／淺褐二丁掛磁磚 + 鋁窗 + 鐵窗格柵 + 冷氣室外機）
    c.fillStyle = "#b5aba0"
    c.fillRect(0, 0, w, h)
    r.fillStyle = "#cfcfcf"
    r.fillRect(0, 0, w, h)

    // 細密二丁掛磁磚縫線與微氣候雨痕
    for (let y = 0; y < h; y += 18) {
      c.fillStyle = "rgba(65,58,52,0.14)"
      c.fillRect(0, y, w, 2)
    }
    for (let x = 0; x < w; x += 52) {
      c.fillStyle = "rgba(65,58,52,0.1)"
      c.fillRect(x, 0, 2, h)
    }
    // 樓板滴水線與陰影
    c.fillStyle = "#8a8278"
    c.fillRect(0, 0, w, 34)
    c.fillStyle = "rgba(35,30,26,0.22)"
    c.fillRect(0, 34, w, 14)

    for (let i = 0; i < 4; i++) {
      const wx = 44 + i * 246
      const wy = 112
      const ww = 162
      const wh = 228

      // 窗台雨痕
      const st = c.createLinearGradient(wx, wy + wh, wx, wy + wh + 74)
      st.addColorStop(0, "rgba(42,38,34,0.28)")
      st.addColorStop(1, "rgba(42,38,34,0)")
      c.fillStyle = st
      c.fillRect(wx, wy + wh, ww, 74)

      // 深色鋁門窗外框
      c.fillStyle = "#2b2f35"
      c.fillRect(wx - 6, wy - 6, ww + 12, wh + 12)
      c.fillStyle = "#1d252e"
      c.fillRect(wx, wy, ww, wh)
      r.fillStyle = "#222222"
      r.fillRect(wx, wy, ww, wh)

      // 夜間室內溫暖燈光（自然錯落亮暗）
      if (i !== 2) {
        e.fillStyle = i === 1 ? "#d6e5f5" : "#ffd694"
        e.fillRect(wx + 6, wy + 8, ww - 12, wh - 16)
      }

      // 中央推拉窗框 + 臺北常見鐵窗橫桿
      c.fillStyle = "#363b42"
      c.fillRect(wx + ww / 2 - 4, wy, 8, wh)
      e.fillStyle = "#000000"
      e.fillRect(wx + ww / 2 - 4, wy, 8, wh)
      if (i % 2 === 0) {
        c.fillStyle = "rgba(95,100,108,0.65)"
        for (let gy = wy + 128; gy < wy + wh; gy += 22) {
          c.fillRect(wx, gy, ww, 4)
        }
      }
      // 窗旁冷氣室外機箱
      if (i === 1 || i === 3) {
        const ax = wx + ww + 14
        const ay = wy + 142
        c.fillStyle = "#d2cfc6"
        c.fillRect(ax, ay, 56, 46)
        c.fillStyle = "#484c52"
        c.beginPath()
        c.arc(ax + 22, ay + 23, 14, 0, Math.PI * 2)
        c.fill()
      }
    }
  }

  const map = canvasTex(col, true, true)
  const roughMap = canvasTex(rough, true, false)
  const emissiveMap = canvasTex(em, true, true)

  const mat = new THREE.MeshStandardMaterial({
    map,
    roughnessMap: roughMap,
    roughness: style === "glass" ? 0.45 : 0.85,
    metalness: style === "glass" ? 0.35 : 0.06,
    emissive: new THREE.Color("#ffffff"),
    emissiveMap,
    emissiveIntensity: style === "shopfront" ? 0.95 : 0.65,
    envMapIntensity: style === "glass" ? 1.35 : 0.65,
    side: THREE.DoubleSide,
  })
  windowMats.push(mat)
  return mat
}

function signCanvasTexture(text: string, bg: string): THREE.CanvasTexture {
  const c = document.createElement("canvas")
  c.width = 512
  c.height = 144
  const ctx = c.getContext("2d")!
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, 512, 144)
  ctx.strokeStyle = "rgba(255,255,255,0.48)"
  ctx.lineWidth = 6
  ctx.strokeRect(8, 8, 496, 128)
  ctx.fillStyle = bg === "#e8b944" || bg === "#e5dec9" ? "#191512" : "#faf7f0"
  ctx.font = "700 62px 'Noto Sans TC', sans-serif"
  ctx.textBaseline = "middle"
  ctx.textAlign = "center"
  ctx.fillText(text.length > 9 ? `${text.slice(0, 9)}…` : text, 256, 74)
  return canvasTex(c)
}

function framedLightBox(text: string, bg: string, signMats: THREE.MeshStandardMaterial[]): THREE.Group {
  const g = new THREE.Group()
  const tex = signCanvasTexture(text, bg)
  const faceMat = new THREE.MeshStandardMaterial({
    map: tex,
    emissive: new THREE.Color("#ffffff"),
    emissiveMap: tex,
    emissiveIntensity: 0.68,
    roughness: 0.35,
    metalness: 0.05,
  })
  signMats.push(faceMat)
  const frameMat = new THREE.MeshStandardMaterial({ color: "#2b2f35", roughness: 0.5, metalness: 0.7 })
  const box = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.92, 0.16), [
    frameMat,
    frameMat,
    frameMat,
    frameMat,
    faceMat,
    faceMat,
  ])
  box.castShadow = true
  g.add(box)
  return g
}

function streetPlate(text: string): THREE.Group {
  const g = new THREE.Group()
  const poleMat = new THREE.MeshStandardMaterial({ color: "#7f868d", roughness: 0.42, metalness: 0.75 })
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 3.4, 10), poleMat)
  pole.position.y = 1.7
  pole.castShadow = true
  const c = document.createElement("canvas")
  c.width = 512
  c.height = 144
  const ctx = c.getContext("2d")!
  ctx.fillStyle = "#125c3c"
  ctx.fillRect(0, 0, 512, 144)
  ctx.strokeStyle = "#f2f4f0"
  ctx.lineWidth = 8
  ctx.strokeRect(8, 8, 496, 128)
  ctx.fillStyle = "#ffffff"
  ctx.font = "700 66px 'Noto Sans TC', sans-serif"
  ctx.textBaseline = "middle"
  ctx.textAlign = "center"
  ctx.fillText(text, 256, 74)
  const tex = canvasTex(c)
  const faceMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.38, metalness: 0.1 })
  const edgeMat = new THREE.MeshStandardMaterial({ color: "#d7dcd8", roughness: 0.5, metalness: 0.5 })
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.5, 0.06), [
    edgeMat,
    edgeMat,
    edgeMat,
    edgeMat,
    faceMat,
    faceMat,
  ])
  board.position.y = 3.25
  board.castShadow = true
  g.add(pole, board)
  return g
}

export function signSprite(text: string, accent: string): THREE.Sprite {
  const c = document.createElement("canvas")
  c.width = 512
  c.height = 128
  const g = c.getContext("2d")!
  g.fillStyle = "rgba(12, 14, 18, 0.88)"
  g.fillRect(0, 0, 512, 128)
  g.fillStyle = accent
  g.fillRect(0, 0, 10, 128)
  g.font = "600 52px 'Noto Sans TC', sans-serif"
  g.fillStyle = "#f6f2ea"
  g.textBaseline = "middle"
  g.fillText(text.length > 12 ? `${text.slice(0, 12)}…` : text, 26, 66)
  const tex = canvasTex(c)
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }))
  sprite.scale.set(6.8, 1.7, 1)
  return sprite
}

function fitBuildingModel(
  assets: AssetBank,
  slug: string,
  ox: number,
  oz: number,
  width: number,
  depth: number,
  height: number,
  yaw: number,
): THREE.Group {
  const asset = assets.models[slug]
  const clone = cloneStatic(asset)
  const sx = Math.max(0.45, Math.min(1.65, width / Math.max(1, asset.size.x)))
  const sz = Math.max(0.45, Math.min(1.65, depth / Math.max(1, asset.size.z)))
  const sy = Math.max(0.55, Math.min(1.55, height / Math.max(1, asset.size.y)))
  clone.scale.set(sx, sy, sz)
  clone.position.set(ox, 0, oz)
  clone.rotation.y = yaw
  return clone
}

function buildRedHouseRoof(pts: [number, number][], baseY: number): THREE.Group {
  const g = new THREE.Group()
  const [cx, cz] = centroid(pts)
  let maxR = 0
  for (const p of pts) maxR = Math.max(maxR, Math.hypot(p[0] - cx, p[1] - cz))
  const rMain = Math.min(13.5, Math.max(7.5, maxR * 0.62))

  const slateMat = new THREE.MeshStandardMaterial({ color: "#34373c", roughness: 0.72, metalness: 0.15 })
  const trimMat = new THREE.MeshStandardMaterial({ color: "#d6ccbc", roughness: 0.65, metalness: 0.08 })
  const brickMat = new THREE.MeshStandardMaterial({ color: "#7f3327", roughness: 0.8, metalness: 0.05 })

  const cornice = new THREE.Mesh(new THREE.CylinderGeometry(rMain * 1.04, rMain * 1.06, 0.55, 8), trimMat)
  cornice.position.set(cx, baseY + 0.25, cz)
  cornice.castShadow = true
  g.add(cornice)

  const roof = new THREE.Mesh(new THREE.ConeGeometry(rMain * 1.04, 4.4, 8), slateMat)
  roof.position.set(cx, baseY + 2.7, cz)
  roof.castShadow = true
  g.add(roof)

  const cupolaBase = new THREE.Mesh(new THREE.CylinderGeometry(rMain * 0.28, rMain * 0.3, 1.8, 8), brickMat)
  cupolaBase.position.set(cx, baseY + 5.1, cz)
  cupolaBase.castShadow = true
  g.add(cupolaBase)

  const cupolaTop = new THREE.Mesh(new THREE.ConeGeometry(rMain * 0.34, 2.2, 8), slateMat)
  cupolaTop.position.set(cx, baseY + 7.1, cz)
  cupolaTop.castShadow = true
  g.add(cupolaTop)

  return g
}

export function buildDistrict(map: GameMap, assets: AssetBank): District {
  const objects: THREE.Object3D[] = []
  const wetMats: THREE.MeshStandardMaterial[] = []
  const lamps: THREE.PointLight[] = []
  const signMats: THREE.MeshStandardMaterial[] = []
  const windowMats: THREE.MeshStandardMaterial[] = []
  const staticCircles: StaticCircle[] = []
  const knockProps: KnockProp[] = []
  const propMeshes = new Map<string, THREE.Object3D>()
  const cullables: CullEntry[] = []

  const addCull = (obj: THREE.Object3D, x: number, z: number, maxDist: number) => {
    objects.push(obj)
    cullables.push({ obj, x, z, maxDist })
  }

  const bnd = map.bounds
  const spanX = bnd.maxX - bnd.minX + 180
  const spanZ = bnd.maxZ - bnd.minZ + 180
  const groundMat = pbrSurface(assets.materials["paving-slabs"], {
    color: "#dad4ca",
    repeatX: spanX / 4.2,
    repeatY: spanZ / 4.2,
    normalScale: 0.78,
    envMapIntensity: 0.62,
  })
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(spanX, spanZ), groundMat)
  ground.rotation.x = -Math.PI / 2
  ground.position.set((bnd.minX + bnd.maxX) / 2, 0, (bnd.minZ + bnd.maxZ) / 2)
  ground.receiveShadow = true
  objects.push(ground)
  wetMats.push(groundMat)

  const asphalt = bucket()
  const walk = bucket()
  const brick = bucket()
  const curbs = bucket()
  const dashes = bucket()
  const yellowLines = bucket()
  const zebras = bucket()

  for (const road of map.roads) {
    const isPed = road.kind === "pedestrian" || road.kind === "living_street"
    const isMajor = road.kind === "primary" || road.kind === "secondary"
    const target = isPed ? brick : road.kind === "service" ? walk : asphalt
    const y = isPed ? 0.04 : road.kind === "service" ? 0.025 : 0.032

    // Sidewalk apron & curb strips along motor roads
    if (!isPed && road.kind !== "service") {
      ribbon(walk, road.pts, road.width + 3.4, 0.014, 3.6)
      for (let i = 0; i < road.pts.length - 1; i++) {
        const a = road.pts[i]
        const b = road.pts[i + 1]
        const len = Math.hypot(b[0] - a[0], b[1] - a[1])
        if (len < 3) continue
        const yaw = Math.atan2(b[0] - a[0], b[1] - a[1])
        const nx = -(b[1] - a[1]) / len
        const nz = (b[0] - a[0]) / len
        const mx = (a[0] + b[0]) * 0.5
        const mz = (a[1] + b[1]) * 0.5
        const off = road.width * 0.5 + 0.14
        pushBox(curbs, mx + nx * off, 0.06, mz + nz * off, 0.24, 0.12, len, yaw)
        pushBox(curbs, mx - nx * off, 0.06, mz - nz * off, 0.24, 0.12, len, yaw)
      }
    }

    ribbon(target, road.pts, road.width, y, isPed ? 2.6 : 4.2)

    if (isMajor || road.kind === "tertiary") {
      for (let i = 0; i < road.pts.length - 1; i++) {
        const a = road.pts[i]
        const b = road.pts[i + 1]
        const len = Math.hypot(b[0] - a[0], b[1] - a[1])
        if (len < 8) continue
        const dx = (b[0] - a[0]) / len
        const dz = (b[1] - a[1]) / len
        const nx = -dz
        const nz = dx

        if (isMajor) {
          // 臺北主幹道雙黃實線
          const gap = 0.18
          ribbon(
            yellowLines,
            [
              [a[0] + nx * gap, a[1] + nz * gap],
              [b[0] + nx * gap, b[1] + nz * gap],
            ],
            0.13,
            0.052,
            4,
          )
          ribbon(
            yellowLines,
            [
              [a[0] - nx * gap, a[1] - nz * gap],
              [b[0] - nx * gap, b[1] - nz * gap],
            ],
            0.13,
            0.052,
            4,
          )
          // 雙向車道白虛線
          if (road.width >= 10) {
            const laneOff = road.width * 0.25
            for (const side of [-1, 1]) {
              const count = Math.floor(len / 7.5)
              for (let k = 0; k < count; k++) {
                const t0 = (k * 7.5 + 1.2) / len
                const t1 = Math.min(1, (k * 7.5 + 4.4) / len)
                ribbon(
                  dashes,
                  [
                    [a[0] + dx * len * t0 + nx * laneOff * side, a[1] + dz * len * t0 + nz * laneOff * side],
                    [a[0] + dx * len * t1 + nx * laneOff * side, a[1] + dz * len * t1 + nz * laneOff * side],
                  ],
                  0.14,
                  0.052,
                  4,
                )
              }
            }
          }
        } else {
          const count = Math.floor(len / 7)
          for (let k = 0; k < count; k++) {
            const t0 = (k * 7 + 1) / len
            const t1 = Math.min(1, (k * 7 + 4) / len)
            ribbon(
              dashes,
              [
                [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0],
                [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1],
              ],
              0.15,
              0.052,
              4,
            )
          }
        }

        // 斑馬線
        if (isMajor && len > 20 && i % 2 === 0) {
          const mx = a[0] + dx * 4.5
          const mz = a[1] + dz * 4.5
          const yaw = Math.atan2(dx, dz)
          const span = road.width * 0.78
          for (let k = -3; k <= 3; k++) {
            pushBox(zebras, mx + dx * k * 0.72, 0.054, mz + dz * k * 0.72, span, 0.015, 0.36, yaw)
          }
        }
      }
    }
  }

  const asphaltMat = pbrSurface(assets.materials["asphalt"], {
    color: "#9ca2a9",
    normalScale: 1.0,
    envMapIntensity: 0.85,
    doubleSide: true,
  })
  const walkMat = pbrSurface(assets.materials["paving-slabs"], {
    color: "#e2ddd4",
    normalScale: 0.85,
    envMapIntensity: 0.65,
    doubleSide: true,
  })
  const brickMat = pbrSurface(assets.materials["cobblestone"], {
    color: "#d4a593",
    normalScale: 1.05,
    envMapIntensity: 0.75,
    doubleSide: true,
  })
  const curbMat = pbrSurface(assets.materials["worn-concrete"], {
    color: "#b8b4ac",
    repeatX: 0.5,
    repeatY: 0.5,
    normalScale: 0.8,
  })
  const dashMat = new THREE.MeshStandardMaterial({ color: "#ece8dc", roughness: 0.7, metalness: 0.05, side: THREE.DoubleSide })
  const yellowMat = new THREE.MeshStandardMaterial({ color: "#e5b83b", roughness: 0.68, metalness: 0.05, side: THREE.DoubleSide })
  const zebraMat = new THREE.MeshStandardMaterial({ color: "#f0ede4", roughness: 0.68, metalness: 0.05, side: THREE.DoubleSide })
  wetMats.push(asphaltMat, brickMat, walkMat)

  for (const [b, mat] of [
    [asphalt, asphaltMat],
    [walk, walkMat],
    [brick, brickMat],
    [curbs, curbMat],
    [dashes, dashMat],
    [yellowLines, yellowMat],
    [zebras, zebraMat],
  ] as const) {
    const mesh = meshOf(b, mat, false, true)
    if (mesh) objects.push(mesh)
  }

  // ---- 全圖 215 棟完整擬真臺北建築（絕無素面空白方塊）----
  const shopfrontWalls = bucket()
  const tileWalls = bucket()
  const glassWalls = bucket()
  const redHouseWalls = bucket()
  const historicWalls = bucket()
  const parapets = bucket()
  const roofs: THREE.Mesh[] = []

  const shopfrontMat = makeTaipeiFacadeMat("shopfront", windowMats)
  const tileFacadeMat = makeTaipeiFacadeMat("tile", windowMats)
  const glassFacadeMat = makeTaipeiFacadeMat("glass", windowMats)
  const redHouseMat = makeTaipeiFacadeMat("redhouse", windowMats)
  const historicMat = makeTaipeiFacadeMat("historic", windowMats)
  const roofMat = pbrSurface(assets.materials["worn-concrete"], {
    color: "#76797d",
    repeatX: 0.22,
    repeatY: 0.22,
    normalScale: 0.8,
    doubleSide: true,
  })
  const parapetMat = pbrSurface(assets.materials["worn-concrete"], {
    color: "#8f8b84",
    repeatX: 0.4,
    repeatY: 0.4,
    normalScale: 0.75,
    doubleSide: true,
  })

  const spawn = map.spawn
  let glbBuildings = 0
  let waterTowers = 0
  let rooftopAcs = 0
  let shopBays = 0

  for (const b of map.buildings) {
    if (b.name.includes("地下街") || b.pts.length < 3) continue
    const low = b.name.includes("停車場") || b.kind === "parking" || b.kind === "roof"
    const isRedHouse = b.name.includes("紅樓")
    const isHistoric = b.name.includes("中山堂") || b.name.includes("憲兵隊") || b.palette === "colonial"
    const height = isRedHouse ? 8.8 : low ? 3.8 : Math.max(7.2, Math.min(36, b.levels) * 3.2)
    const obb = orientedBox(b.pts)

    // 僅針對輪廓接近矩形的中小型建築套用真實 3D 公寓／麵店 GLB（絕不使用卡通色塊模型），確保與 OSM 牆面碰撞 1:1 吻合
    const rectArea = obb ? obb.width * obb.depth : 0
    const polyArea = Math.abs(signedArea(b.pts))
    const rectangularity = rectArea > 1 ? polyArea / rectArea : 0
    const dSpawn = obb ? Math.hypot(obb.ox - spawn.x, obb.oz - spawn.z) : 999

    if (
      !isRedHouse &&
      !isHistoric &&
      !low &&
      obb &&
      rectangularity > 0.84 &&
      obb.width >= 5.5 &&
      obb.width <= 19 &&
      obb.depth >= 5.5 &&
      obb.depth <= 16 &&
      height <= 19 &&
      glbBuildings < 52 &&
      dSpawn < 170
    ) {
      const road = nearestRoad(map, obb.ox, obb.oz)
      let yaw = obb.yaw
      if (road) {
        const dot = (road.px - obb.ox) * obb.nx + (road.pz - obb.oz) * obb.nz
        if (dot < 0) yaw += Math.PI
      }
      const pick = hash(b.id)
      const slug =
        obb.width < 8.5 && height < 10.5
          ? "noodle-shop"
          : pick > 0.45
            ? "korean-villa-block"
            : pick > 0.18
              ? "apartment-block"
              : "corner-shop-block"
      const block = fitBuildingModel(assets, slug, obb.ox, obb.oz, obb.width * 0.96, obb.depth * 0.96, height, yaw)
      if (dSpawn > 55) {
        block.traverse((o) => {
          if (o instanceof THREE.Mesh) o.castShadow = false
        })
      }
      objects.push(block)
      glbBuildings++
      continue
    }

    // 其餘全部 160+ 棟建築（包含萬年、誠品、阿曼TiT、萬國、相鐵、西門紅樓、中山堂與外圍街區）：
    // 精確貼合 OSM 多邊形 + 1F 騎樓玻璃櫥窗 + 2F+ 臺北擬真立面 + 女兒牆 + 屋頂水塔／機房！
    if (isRedHouse) {
      addPolyWalls(redHouseWalls, b.pts, 0, height, 6.4, 4.4)
      const roof = roofMesh(b.pts, height + 0.02, roofMat)
      if (roof) roofs.push(roof)
      objects.push(buildRedHouseRoof(b.pts, height))
    } else if (isHistoric) {
      addPolyWalls(historicWalls, b.pts, 0, height, 6.4, 3.6)
      addPolyWalls(parapets, b.pts, height, height + 0.65, 6, 1)
      const roof = roofMesh(b.pts, height + 0.04, roofMat)
      if (roof) roofs.push(roof)
    } else {
      const groundH = low ? height : Math.min(3.6, height * 0.45)
      if (!low) {
        addPolyWalls(shopfrontWalls, b.pts, 0, groundH, 7.6, groundH)
      }
      const isCommercial =
        b.kind === "commercial" ||
        b.kind === "office" ||
        b.kind === "hotel" ||
        b.palette === "hotel" ||
        b.levels >= 10 ||
        b.name.includes("誠品") ||
        b.name.includes("萬年") ||
        b.name.includes("阿曼") ||
        b.name.includes("大樓")
      const upperBucket = isCommercial ? glassWalls : tileWalls
      addPolyWalls(upperBucket, b.pts, low ? 0 : groundH, height, isCommercial ? 7.2 : 6.4, 3.2)
      addPolyWalls(parapets, b.pts, height, height + 0.55, 6, 1)
      const roof = roofMesh(b.pts, height + 0.04, roofMat)
      if (roof) roofs.push(roof)

      // 屋頂電梯機房（6 層以上）
      if (obb && height >= 16) {
        const pw = Math.min(obb.width * 0.36, 7.5)
        const pd = Math.min(obb.depth * 0.36, 6.5)
        pushBox(parapets, obb.ox, height + 1.5, obb.oz, pw, 3.0, pd, obb.yaw)
      }
    }

    // 屋頂不鏽鋼水塔與冷氣室外機（涵蓋全圖！）
    if (obb && !isRedHouse && !low && height >= 8) {
      if (waterTowers < 48 && hash(b.id + ":wt") > 0.52) {
        const wt = cloneStatic(assets.models["roof-water-tower"])
        wt.scale.setScalar(0.58)
        wt.position.set(obb.ox + obb.tx * (obb.width * 0.2), height, obb.oz + obb.tz * (obb.width * 0.2))
        addCull(wt, wt.position.x, wt.position.z, 130)
        waterTowers++
      }
      if (rooftopAcs < 36 && hash(b.id + ":ac") > 0.62) {
        const ac = cloneStatic(assets.models["ac-unit-two-tier-frame"])
        ac.position.set(obb.ox - obb.tx * (obb.width * 0.18), height, obb.oz - obb.tz * (obb.width * 0.18))
        ac.rotation.y = obb.yaw
        addCull(ac, ac.position.x, ac.position.z, 95)
        rooftopAcs++
      }
      // 重要商業騎樓加掛實體 3D 門面套件
      if (shopBays < 24 && dSpawn < 110 && obb.edge.len >= 7 && (b.kind === "retail" || b.kind === "commercial")) {
        const front = cloneStatic(assets.models["housing-facade-shop"])
        const mx = (obb.edge.ax + obb.edge.bx) / 2 + obb.nx * 0.35
        const mz = (obb.edge.az + obb.edge.bz) / 2 + obb.nz * 0.35
        front.position.set(mx, 0, mz)
        front.rotation.y = obb.yaw
        addCull(front, mx, mz, 90)
        shopBays++
      }
    }
  }

  for (const [b, m] of [
    [shopfrontWalls, shopfrontMat],
    [tileWalls, tileFacadeMat],
    [glassWalls, glassFacadeMat],
    [redHouseWalls, redHouseMat],
    [historicWalls, historicMat],
    [parapets, parapetMat],
  ] as const) {
    const mesh = meshOf(b, m, true, true)
    if (mesh) objects.push(mesh)
  }

  if (roofs.length) {
    const merged = mergeGeometries(
      roofs.map((m) => m.geometry as THREE.BufferGeometry),
      false,
    )
    if (merged) {
      const rm = new THREE.Mesh(merged, roofMat)
      rm.receiveShadow = true
      objects.push(rm)
    }
  }

  // ---- 外圍遠景臺北市天際線（讓地圖邊緣永遠看不到空洞虛空）----
  const skyline = bucket()
  const cxMap = (bnd.minX + bnd.maxX) / 2
  const czMap = (bnd.minZ + bnd.maxZ) / 2
  const rxOut = (bnd.maxX - bnd.minX) / 2 + 26
  const rzOut = (bnd.maxZ - bnd.minZ) / 2 + 26
  for (let i = 0; i < 64; i++) {
    const ang = (i / 64) * Math.PI * 2
    const bx = cxMap + Math.cos(ang) * (rxOut + (i % 3) * 18)
    const bz = czMap + Math.sin(ang) * (rzOut + ((i + 1) % 3) * 18)
    const bw = 18 + (hash(`sky-w:${i}`) * 22)
    const bd = 16 + (hash(`sky-d:${i}`) * 18)
    const bh = 24 + (hash(`sky-h:${i}`) * 46)
    pushBox(skyline, bx, bh * 0.5, bz, bw, bh, bd, ang)
  }
  const skylineMesh = meshOf(skyline, glassFacadeMat, false, false)
  if (skylineMesh) objects.push(skylineMesh)

  // ---- 全圖臺北綠色路名牌（含立柱碰撞）----
  const plates = [
    "漢中街",
    "成都路",
    "峨眉街",
    "武昌街一段",
    "武昌街二段",
    "中華路一段",
    "昆明街",
    "寶慶路",
    "衡陽路",
    "西寧南路",
    "漢口街一段",
    "漢口街二段",
    "內江街",
    "康定路",
    "長沙街二段",
  ]
  for (const name of plates) {
    const road = map.roads.find((r) => r.name === name)
    if (!road || road.pts.length < 2) continue
    const idx = Math.floor(road.pts.length / 2)
    const mid = road.pts[idx]
    const nxt = road.pts[Math.min(road.pts.length - 1, idx + 1)]
    const plate = streetPlate(name)
    const yaw = Math.atan2(nxt[0] - mid[0], nxt[1] - mid[1])
    const nx = -Math.cos(yaw)
    const nz = Math.sin(yaw)
    const px = mid[0] + nx * (road.width * 0.48)
    const pz = mid[1] + nz * (road.width * 0.48)
    plate.position.set(px, 0, pz)
    plate.rotation.y = yaw
    addCull(plate, px, pz, 90)
    staticCircles.push({ x: px, z: pz, r: 0.16, kind: "pole" })
  }

  // ---- 全圖繁體中文店家發光招牌（按地標＋全區均勻覆蓋）----
  const named = [
    "7-Eleven",
    "7-ELEVEN",
    "全家",
    "萊爾富",
    "阿宗",
    "老天祿",
    "西門紅樓",
    "中山堂",
    "喜滿客",
    "秀泰",
    "誠品",
    "麥當勞",
    "星巴克",
    "屈臣氏",
    "金峰",
    "派出所",
    "鼎泰豐",
    "捷運",
    "永和",
    "頂呱呱",
    "麵線",
    "冰",
    "茶",
    "滷味",
    "燒肉",
    "火鍋",
    "拉麵",
    "咖啡",
    "旅店",
    "萬年",
    "戲院",
    "藥局",
  ]
  const accents = ["#b82834", "#d99b26", "#167a63", "#224ea8", "#a8336a", "#262a30"]
  const seen = new Set<string>()
  const sortedPlaces = [...map.places].sort(
    (a, b) => Math.hypot(a.x - spawn.x, a.z - spawn.z) - Math.hypot(b.x - spawn.x, b.z - spawn.z),
  )
  let signs = 0
  for (const p of sortedPlaces) {
    if (signs >= 75) break
    if (p.cat === "home") continue
    const nearCore = Math.hypot(p.x - spawn.x, p.z - spawn.z) < 75
    if (!nearCore && !named.some((n) => p.name.includes(n))) continue
    if (seen.has(p.name)) continue
    seen.add(p.name)
    const bg = p.name.includes("紅樓") ? "#7d362d" : p.name.includes("捷運") ? "#e8b944" : accents[signs % accents.length]
    const board = framedLightBox(p.name.replace("西門捷運站", "捷運西門站"), bg, signMats)
    const road = nearestRoad(map, p.x, p.z)
    let sx = p.x
    let sz = p.z
    if (road) {
      const dx = road.px - p.x
      const dz = road.pz - p.z
      const d = Math.hypot(dx, dz) || 1
      const shift = Math.min(d * 0.42, 2.0)
      sx += (dx / d) * shift
      sz += (dz / d) * shift
    }
    board.position.set(sx, p.cat === "landmark" ? 5.9 : 4.75, sz)
    if (road) board.lookAt(road.px, board.position.y, road.pz)
    addCull(board, sx, sz, 110)
    signs++
  }

  // ---- 捷運西門站玻璃出口雨遮 ----
  let exits = 0
  for (const p of map.places) {
    if (exits >= 6 || !p.name.includes("捷運")) continue
    exits++
    const canopy = cloneStatic(assets.models["station-entrance-canopy"])
    canopy.scale.setScalar(0.68)
    canopy.position.set(p.x, 0, p.z)
    const road = nearestRoad(map, p.x, p.z)
    if (road) canopy.rotation.y = road.yaw
    addCull(canopy, p.x, p.z, 120)
    staticCircles.push({ x: p.x, z: p.z, r: 1.5, kind: "planter" })
  }

  // ---- 全圖均勻分布行道樹、路燈、紅綠燈、公車亭與可撞倒街道物件 ----
  const placedTree: [number, number][] = []
  const placedLamp: [number, number][] = []
  const placedSig: [number, number][] = []
  const placedShelter: [number, number][] = []
  const farEnough = (arr: [number, number][], x: number, z: number, minD: number) =>
    arr.every((p) => (p[0] - x) ** 2 + (p[1] - z) ** 2 >= minD * minD)

  let treeN = 0
  let lampN = 0
  let propN = 0
  let bladeN = 0
  let shelterN = 0

  for (const road of map.roads) {
    const ped = road.kind === "pedestrian" || road.kind === "living_street"
    const major = road.kind === "primary" || road.kind === "secondary"
    if (!ped && !major && road.kind !== "residential" && road.kind !== "tertiary") continue

    for (let i = 0; i < road.pts.length - 1; i++) {
      const a = road.pts[i]
      const b = road.pts[i + 1]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (len < 12) continue
      const dx = b[0] - a[0]
      const dz = b[1] - a[1]
      const nx = -dz / len
      const nz = dx / len
      const yaw = Math.atan2(dx, dz)
      const edgeOff = road.width * 0.5 + 0.95

      // 行道樹（全圖每 ~26m 分布，含樹幹剛體碰撞）
      if (treeN < 90 && (ped || major || road.kind === "tertiary")) {
        const tx = a[0] + dx * 0.5 + nx * edgeOff
        const tz = a[1] + dz * 0.5 + nz * edgeOff
        if (farEnough(placedTree, tx, tz, 24)) {
          const treeSlug = treeN % 3 === 0 ? "ginkgo-tree" : "plane-tree"
          const tree = cloneStatic(assets.models[treeSlug])
          const targetH = treeSlug === "ginkgo-tree" ? 7.8 : 7.2
          const sc = (targetH / Math.max(1, assets.models[treeSlug].size.y)) * (0.88 + (treeN % 3) * 0.1)
          tree.scale.setScalar(sc)
          tree.position.set(tx, 0, tz)
          tree.rotation.y = hash(`tree:${treeN}`) * Math.PI * 2
          addCull(tree, tx, tz, 95)
          placedTree.push([tx, tz])
          staticCircles.push({ x: tx, z: tz, r: 0.42, kind: "tree" })
          treeN++
        }
      }

      // 路燈（全圖每 ~24m 分布，含燈柱碰撞）
      if (lampN < 110 && (major || ped || road.kind === "tertiary")) {
        const lx = a[0] + dx * 0.25 - nx * edgeOff
        const lz = a[1] + dz * 0.25 - nz * edgeOff
        if (farEnough(placedLamp, lx, lz, 24)) {
          const lamp = cloneStatic(assets.models["city-street-lamp"])
          lamp.scale.setScalar(0.74)
          lamp.position.set(lx, 0, lz)
          lamp.rotation.y = yaw + Math.PI / 2
          addCull(lamp, lx, lz, 95)
          placedLamp.push([lx, lz])
          staticCircles.push({ x: lx, z: lz, r: 0.22, kind: "pole" })
          if (lamps.length < 3 && Math.hypot(lx - spawn.x, lz - spawn.z) < 42) {
            const light = new THREE.PointLight("#ffd6a3", 0, 28, 1.55)
            light.position.set(lx + nx * 1.4, 6.2, lz + nz * 1.4)
            lamps.push(light)
            objects.push(light)
          }
          lampN++
        }
      }

      // 主幹道懸臂紅綠燈（全圖路口均勻配置）
      if (major && placedSig.length < 28) {
        const sx = a[0] + nx * (road.width * 0.48)
        const sz = a[1] + nz * (road.width * 0.48)
        if (farEnough(placedSig, sx, sz, 45)) {
          const sig = cloneStatic(assets.models["horizontal-traffic-signal"])
          sig.position.set(sx, 0, sz)
          sig.rotation.y = yaw + Math.PI / 2
          addCull(sig, sx, sz, 105)
          placedSig.push([sx, sz])
          staticCircles.push({ x: sx, z: sz, r: 0.26, kind: "pole" })
        }
      }

      // 主幹道公車候車亭（中華路、成都路、西寧南路等）
      if (major && shelterN < 10 && len > 24) {
        const bx = a[0] + dx * 0.62 + nx * (road.width * 0.5 + 1.65)
        const bz = a[1] + dz * 0.62 + nz * (road.width * 0.5 + 1.65)
        if (farEnough(placedShelter, bx, bz, 85)) {
          const sh = cloneStatic(assets.models["glass-bus-shelter"])
          sh.position.set(bx, 0, bz)
          sh.rotation.y = yaw + Math.PI / 2
          addCull(sh, bx, bz, 100)
          placedShelter.push([bx, bz])
          staticCircles.push({ x: bx, z: bz, r: 1.2, kind: "planter" })
          shelterN++
        }
      }

      // 徒步區與人行道街道設施：花台（固體）、黑鋼車阻／黑板立牌／垃圾桶（可被車撞飛撞倒！）
      if ((ped || major) && propN < 68 && len > 15) {
        const px = a[0] + dx * 0.72 + nx * (road.width * 0.44)
        const pz = a[1] + dz * 0.72 + nz * (road.width * 0.44)
        const kind = propN % 4
        if (kind === 0) {
          const planter = cloneStatic(assets.models["concrete-planter"])
          planter.position.set(px, 0, pz)
          planter.rotation.y = yaw
          addCull(planter, px, pz, 80)
          staticCircles.push({ x: px, z: pz, r: 0.78, kind: "planter" })
        } else {
          const pKind: KnockProp["kind"] = kind === 1 ? "sign" : kind === 2 ? "bin" : "bollard"
          const slug =
            pKind === "sign"
              ? "a-frame-chalkboard-sign"
              : pKind === "bin"
                ? "city-litter-bin"
                : "black-steel-street-bollard"
          const obj = cloneStatic(assets.models[slug])
          const pyaw = pKind === "sign" ? yaw + 0.35 : yaw
          obj.position.set(px, 0, pz)
          obj.rotation.y = pyaw
          const pid = `prop-${propN}`
          addCull(obj, px, pz, 80)
          propMeshes.set(pid, obj)
          knockProps.push({
            id: pid,
            x: px,
            z: pz,
            yaw: pyaw,
            r: pKind === "bin" ? 0.32 : pKind === "sign" ? 0.34 : 0.18,
            vx: 0,
            vz: 0,
            tilt: 0,
            tiltVel: 0,
            tiltDirX: 0,
            tiltDirZ: 1,
            knocked: false,
            kind: pKind,
          })
        }
        propN++
      }

      // 徒步區建築側掛式垂直看板
      if (ped && bladeN < 32 && len > 14) {
        const bx = a[0] + dx * 0.4 - nx * (road.width * 0.54)
        const bz = a[1] + dz * 0.4 - nz * (road.width * 0.54)
        const blade = cloneStatic(assets.models[bladeN % 2 === 0 ? "blade-sign-large" : "blade-sign-small"])
        blade.position.set(bx, 4.3 + (bladeN % 3) * 0.7, bz)
        blade.rotation.y = yaw + Math.PI / 2
        addCull(blade, bx, bz, 85)
        bladeN++
      }
    }
  }

  // ---- 路邊停放機車群（含實體碰撞，全圖均勻分布）----
  const parkedColors = [0xd9483b, 0xebedf0, 0x2c343e, 0x3b6ea5, 0x4b6352, 0xc7a048]
  let parkedN = 0
  for (const road of map.roads) {
    if (road.kind === "primary" || parkedN >= 34) continue
    for (let i = 0; i < road.pts.length - 1 && parkedN < 34; i++) {
      const a = road.pts[i]
      const b = road.pts[i + 1]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (len < 16) continue
      const dx = (b[0] - a[0]) / len
      const dz = (b[1] - a[1]) / len
      const nx = -dz
      const nz = dx
      const yaw = Math.atan2(dx, dz)
      const count = Math.min(2, Math.floor(len / 12))
      for (let r = 0; r < count && parkedN < 34; r++) {
        const t = (r + 0.7) / (count + 0.8)
        const x = a[0] + dx * len * t + nx * (road.width * 0.42)
        const z = a[1] + dz * len * t + nz * (road.width * 0.42)
        const sco = cloneStatic(assets.models["motor-scooter-lod2"], parkedColors[parkedN % parkedColors.length])
        sco.position.set(x, 0, z)
        sco.rotation.y = yaw + Math.PI / 2 + (hash(`pk:${parkedN}`) - 0.5) * 0.2
        addCull(sco, x, z, 72)
        staticCircles.push({ x, z, r: 0.62, kind: "scooter" })
        parkedN++
      }
    }
  }

  return { objects, wetMats, lamps, signMats, windowMats, staticCircles, knockProps, propMeshes, cullables }
}

function buildVehicleRig(model: THREE.Group, kind: "car" | "scooter"): VehicleRig {
  const root = new THREE.Group()
  const body = new THREE.Group()
  body.add(model)
  root.add(body)

  const wheels: THREE.Object3D[] = []
  const steerNodes: THREE.Object3D[] = []
  let fork: THREE.Object3D | null = null
  const headlightMats: THREE.MeshStandardMaterial[] = []
  const brakeMats: THREE.MeshStandardMaterial[] = []

  model.traverse((obj) => {
    const n = obj.name
    if (kind === "car") {
      if (n === "wheel_FL" || n === "wheel_FR" || n === "wheel_RL" || n === "wheel_RR") wheels.push(obj)
      if (n === "steer_FL" || n === "steer_FR") steerNodes.push(obj)
    } else {
      if (n === "wheel_F" || n === "wheel_R") wheels.push(obj)
      if (n === "fork") fork = obj
    }
    if (obj instanceof THREE.Mesh) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      const next = mats.map((m) => {
        if (!(m instanceof THREE.MeshStandardMaterial)) return m
        const mn = (m.name || "").toLowerCase()
        if (mn.includes("light_front") || mn === "lamp") {
          const copy = m.clone()
          copy.emissive = new THREE.Color("#fff5dc")
          copy.emissiveIntensity = 0.25
          headlightMats.push(copy)
          return copy
        }
        if (mn.includes("lamp_red") || mn.includes("light_rear") || mn === "red") {
          const copy = m.clone()
          copy.emissive = new THREE.Color("#ff1f1f")
          copy.emissiveIntensity = 0.18
          brakeMats.push(copy)
          return copy
        }
        return m
      })
      obj.material = Array.isArray(obj.material) ? next : next[0]
    }
  })

  return { root, body, kind, wheels, steerNodes, fork, headlightMats, brakeMats, headlightBeam: null }
}

export function makeScooter(assets: AssetBank, color: number, delivery = false, lightLod = false): VehicleRig {
  const slug = delivery ? "delivery-scooter" : lightLod ? "motor-scooter-lod2" : "motor-scooter"
  return buildVehicleRig(cloneStatic(assets.models[slug], color), "scooter")
}

export function makeCar(assets: AssetBank, color: number, variant = 0): VehicleRig {
  const pool = ["yellow-taxi", "family-sedan", "hatchback", "suv", "police-car"] as const
  const slug = pool[variant % pool.length]
  const tint = slug === "yellow-taxi" || slug === "police-car" ? undefined : color
  return buildVehicleRig(cloneStatic(assets.models[slug], tint), "car")
}

export function makePerson(
  assets: AssetBank,
  color: string,
  withScooter: boolean,
  role = "",
  sex: "m" | "f" = "m",
  age = 26,
): PersonRig {
  const group = new THREE.Group()
  let slug = "casual-walker"
  if (role === "工班") slug = "road-worker"
  else if (sex === "f") slug = hash(color + role) > 0.35 ? "hiker" : "cyclist"
  else if (age >= 45) slug = "dog-walker"

  const asset = assets.models[slug]
  const body = cloneSkinned(asset, color)
  body.name = "rig"
  group.add(body)

  const mixer = new THREE.AnimationMixer(body)
  const idleClip = asset.animations.find((a) => a.name === "idle") ?? asset.animations[0]
  const walkClip = asset.animations.find((a) => a.name === "walk") ?? asset.animations[1] ?? idleClip
  const idleAction = idleClip ? mixer.clipAction(idleClip) : null
  const walkAction = walkClip ? mixer.clipAction(walkClip) : null
  if (idleAction) {
    idleAction.play()
    idleAction.time = hash(color + role + String(age)) * 4
  }
  if (walkAction && walkAction !== idleAction) {
    walkAction.play()
    walkAction.setEffectiveWeight(0)
  }

  const bones: PersonRig["bones"] = {
    hips: body.getObjectByName("hips") ?? undefined,
    spine: body.getObjectByName("spine") ?? undefined,
    thighL: body.getObjectByName("thigh_L") ?? undefined,
    thighR: body.getObjectByName("thigh_R") ?? undefined,
    calfL: body.getObjectByName("calf_L") ?? undefined,
    calfR: body.getObjectByName("calf_R") ?? undefined,
    upperL: body.getObjectByName("upperarm_L") ?? undefined,
    upperR: body.getObjectByName("upperarm_R") ?? undefined,
    foreL: body.getObjectByName("forearm_L") ?? undefined,
    foreR: body.getObjectByName("forearm_R") ?? undefined,
  }
  const restY = bones.hips ? bones.hips.position.y : 0.95

  let ride: VehicleRig | null = null
  if (withScooter) {
    const sco = makeScooter(assets, 0x2c343e, role === "外送員", true)
    sco.root.name = "ride"
    sco.root.visible = false
    group.add(sco.root)
    ride = sco
  }

  return { group, mixer, idleAction, walkAction, active: "idle", walkWeight: 0, visualYaw: Number.NaN, bones, restY, ride }
}

const _qRoot = new THREE.Quaternion()
const _qParent = new THREE.Quaternion()
const _qLocalAxis = new THREE.Quaternion()
const _vAxis = new THREE.Vector3()
const _qDelta = new THREE.Quaternion()

function rotateBoneInRoot(root: THREE.Object3D, bone: THREE.Object3D | undefined, ax: number, ay: number, az: number, angle: number) {
  if (!bone?.parent) return
  root.updateMatrixWorld(true)
  root.getWorldQuaternion(_qRoot)
  bone.parent.getWorldQuaternion(_qParent)
  _qLocalAxis.copy(_qParent).invert().multiply(_qRoot)
  _vAxis.set(ax, ay, az).normalize().applyQuaternion(_qLocalAxis)
  _qDelta.setFromAxisAngle(_vAxis, angle)
  bone.quaternion.premultiply(_qDelta)
}

export function posePerson(
  rig: PersonRig,
  dt: number,
  moving: boolean,
  riding: boolean,
  fallProgress = 0,
  speedRatio = 1,
) {
  if (rig.ride) rig.ride.root.visible = riding
  const body = rig.group.getObjectByName("rig")

  if (fallProgress > 0 && body) {
    // 被車輛撞飛倒地翻滾姿勢，隨後緩慢起身
    const lay = Math.min(1, fallProgress * 2.2)
    body.position.set(0, 0.16 * lay, 0)
    body.rotation.set(-Math.PI * 0.46 * lay, 0, 0.25 * lay)
    rig.mixer.update(dt * 0.15)
    return
  }
  if (body) body.rotation.set(0, 0, 0)

  if (riding) {
    if (rig.active !== "idle") {
      rig.active = "idle"
      rig.walkWeight = 0
      rig.walkAction?.setEffectiveWeight(0)
      rig.idleAction?.setEffectiveWeight(1)
    }
    rig.mixer.update(dt * 0.2)
    if (body) {
      body.position.set(0, -0.2, -0.22)
      rotateBoneInRoot(body, rig.bones.spine, 1, 0, 0, 0.16)
      rotateBoneInRoot(body, rig.bones.thighL, 1, 0, 0, -1.25)
      rotateBoneInRoot(body, rig.bones.thighR, 1, 0, 0, -1.25)
      rotateBoneInRoot(body, rig.bones.thighL, 0, 0, 1, 0.14)
      rotateBoneInRoot(body, rig.bones.thighR, 0, 0, 1, -0.14)
      rotateBoneInRoot(body, rig.bones.calfL, 1, 0, 0, 1.2)
      rotateBoneInRoot(body, rig.bones.calfR, 1, 0, 0, 1.2)
      rotateBoneInRoot(body, rig.bones.upperL, 1, 0, 0, -0.95)
      rotateBoneInRoot(body, rig.bones.upperR, 1, 0, 0, -0.95)
      rotateBoneInRoot(body, rig.bones.upperL, 0, 1, 0, -0.15)
      rotateBoneInRoot(body, rig.bones.upperR, 0, 1, 0, 0.15)
      rotateBoneInRoot(body, rig.bones.foreL, 1, 0, 0, -0.25)
      rotateBoneInRoot(body, rig.bones.foreR, 1, 0, 0, -0.25)
    }
    return
  }

  if (body) body.position.set(0, 0, 0)
  const targetWeight = moving ? 1 : 0
  rig.walkWeight += (targetWeight - rig.walkWeight) * (1 - Math.exp(-dt * 11))
  rig.active = rig.walkWeight > 0.5 ? "walk" : "idle"
  if (rig.idleAction && rig.walkAction && rig.idleAction !== rig.walkAction) {
    rig.walkAction.setEffectiveWeight(rig.walkWeight)
    rig.idleAction.setEffectiveWeight(1 - rig.walkWeight)
  }
  const rate = 1 + rig.walkWeight * (Math.max(0.55, Math.min(1.75, speedRatio)) * 1.15 - 1)
  rig.mixer.update(dt * rate)
}
