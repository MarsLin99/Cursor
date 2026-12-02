import * as THREE from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import { cloneSkinned, cloneStatic, pbrSurface, type AssetBank } from "./assets"
import type { GameMap } from "./types"
import { hash } from "./types"

type Bucket = { pos: number[]; uv: number[]; nrm: number[] }

export interface District {
  objects: THREE.Object3D[]
  wetMats: THREE.MeshStandardMaterial[]
  lamps: THREE.PointLight[]
  signMats: THREE.MeshStandardMaterial[]
}

export interface PersonRig {
  group: THREE.Group
  mixer: THREE.AnimationMixer
  idleAction: THREE.AnimationAction | null
  walkAction: THREE.AnimationAction | null
  active: "idle" | "walk"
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
  ride: THREE.Object3D | null
}

function bucket(): Bucket {
  return { pos: [], uv: [], nrm: [] }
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

function canvasTex(c: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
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

function orientedBox(pts: [number, number][]) {
  const edge = longestEdge(pts)
  if (!edge || edge.len < 0.5) return null
  const [cx, cz] = centroid(pts)
  const [nx, nz] = outward(edge, cx, cz)
  const tx = (edge.bx - edge.ax) / edge.len
  const tz = (edge.bz - edge.az) / edge.len
  let minT = Infinity
  let maxT = -Infinity
  let minN = Infinity
  let maxN = -Infinity
  for (const [px, pz] of pts) {
    const rx = px - cx
    const rz = pz - cz
    const pt = rx * tx + rz * tz
    const pn = rx * nx + rz * nz
    if (pt < minT) minT = pt
    if (pt > maxT) maxT = pt
    if (pn < minN) minN = pn
    if (pn > maxN) maxN = pn
  }
  const midT = (minT + maxT) / 2
  const midN = (minN + maxN) / 2
  const ox = cx + tx * midT + nx * midN
  const oz = cz + tz * midT + nz * midN
  const width = maxT - minT
  const depth = maxN - minN
  const yaw = Math.atan2(nx, nz)
  return { ox, oz, width, depth, yaw, tx, tz, nx, nz, edge }
}

function nearestRoad(map: GameMap, x: number, z: number): { yaw: number; px: number; pz: number; dist: number } | null {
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
  return best > 80 * 80 ? null : { yaw, px, pz, dist: Math.sqrt(best) }
}

function addPolyWalls(wallBucket: Bucket, pts: [number, number][], y0: number, y1: number, tileSize = 2.6) {
  let u = 0
  const v = (y1 - y0) / tileSize
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (len < 0.35) continue
    const u1 = u + len / tileSize
    pushQuad(wallBucket, a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y1, a[1], u, 0, u1, v)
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
    const mesh = new THREE.Mesh(geo, material)
    mesh.receiveShadow = true
    return mesh
  } catch {
    return null
  }
}

function framedLightBox(text: string, bg: string, signMats: THREE.MeshStandardMaterial[]): THREE.Group {
  const g = new THREE.Group()
  const c = document.createElement("canvas")
  c.width = 512
  c.height = 144
  const ctx = c.getContext("2d")!
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, 512, 144)
  ctx.strokeStyle = "rgba(255,255,255,0.45)"
  ctx.lineWidth = 6
  ctx.strokeRect(8, 8, 496, 128)
  ctx.fillStyle = bg === "#e8b944" || bg === "#e5dec9" ? "#191512" : "#faf7f0"
  ctx.font = "700 66px 'Noto Sans TC', sans-serif"
  ctx.textBaseline = "middle"
  ctx.textAlign = "center"
  ctx.fillText(text.length > 9 ? `${text.slice(0, 9)}…` : text, 256, 74)
  const tex = canvasTex(c)
  const faceMat = new THREE.MeshStandardMaterial({
    map: tex,
    emissive: new THREE.Color("#ffffff"),
    emissiveMap: tex,
    emissiveIntensity: 0.55,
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
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 3.4, 12), poleMat)
  pole.position.y = 1.7
  pole.castShadow = true
  const c = document.createElement("canvas")
  c.width = 512
  c.height = 128
  const ctx = c.getContext("2d")!
  ctx.fillStyle = "#0e5c3a"
  ctx.fillRect(0, 0, 512, 128)
  ctx.strokeStyle = "#f2f5ef"
  ctx.lineWidth = 8
  ctx.strokeRect(8, 8, 496, 112)
  ctx.fillStyle = "#f4f7f2"
  ctx.font = "700 62px 'Noto Sans TC', sans-serif"
  ctx.textBaseline = "middle"
  ctx.textAlign = "center"
  ctx.fillText(text, 256, 66)
  const tex = canvasTex(c)
  const faceMat = new THREE.MeshStandardMaterial({
    map: tex,
    emissive: new THREE.Color("#d9ffe8"),
    emissiveMap: tex,
    emissiveIntensity: 0.12,
    roughness: 0.4,
    metalness: 0.15,
  })
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.44, 0.04), [
    poleMat,
    poleMat,
    poleMat,
    poleMat,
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
  const sx = Math.max(0.35, Math.min(2.2, width / Math.max(1, asset.size.x)))
  const sz = Math.max(0.35, Math.min(2.2, depth / Math.max(1, asset.size.z)))
  const sy = Math.max(0.45, Math.min(1.7, height / Math.max(1, asset.size.y)))
  clone.scale.set(sx, sy, sz)
  clone.position.set(ox, 0, oz)
  clone.rotation.y = yaw
  return clone
}

export function buildDistrict(map: GameMap, assets: AssetBank): District {
  const objects: THREE.Object3D[] = []
  const wetMats: THREE.MeshStandardMaterial[] = []
  const lamps: THREE.PointLight[] = []
  const signMats: THREE.MeshStandardMaterial[] = []

  const groundMat = pbrSurface(assets.materials["paving-slabs"], {
    color: "#c8c4bc",
    repeatX: 260,
    repeatY: 260,
    normalScale: 0.75,
    envMapIntensity: 0.65,
  })
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), groundMat)
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  objects.push(ground)

  const asphalt = bucket()
  const walk = bucket()
  const brick = bucket()
  const dashes = bucket()
  const zebras = bucket()
  for (const road of map.roads) {
    const ped = road.kind === "pedestrian" || road.kind === "living_street"
    if (ped) {
      ribbon(brick, road.pts, road.width, 0.03, 2.2)
    } else {
      ribbon(walk, road.pts, road.width + 3.4, 0.018, 2.2)
      ribbon(asphalt, road.pts, road.width * 0.78, 0.04, 4.0)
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
              0.052,
              4,
            )
          }
          if (road.kind === "primary" && len > 26 && i % 3 === 0) {
            const mx = (a[0] + b[0]) / 2
            const mz = (a[1] + b[1]) / 2
            const yaw = Math.atan2(b[0] - a[0], b[1] - a[1])
            const span = road.width * 0.72
            for (let k = -4; k <= 4; k++) {
              const ox = Math.sin(yaw) * k * 0.85
              const oz = Math.cos(yaw) * k * 0.85
              pushBox(zebras, mx + ox, 0.055, mz + oz, span, 0.015, 0.42, yaw)
            }
          }
        }
      }
    }
  }

  const asphaltMat = pbrSurface(assets.materials["asphalt"], {
    color: "#a8aeb5",
    normalScale: 1.0,
    envMapIntensity: 0.9,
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
  const dashMat = new THREE.MeshStandardMaterial({ color: "#e8e4d8", roughness: 0.72, metalness: 0.05, side: THREE.DoubleSide })
  const zebraMat = new THREE.MeshStandardMaterial({ color: "#eeebe2", roughness: 0.68, metalness: 0.05, side: THREE.DoubleSide })
  wetMats.push(asphaltMat, brickMat, walkMat)

  for (const [b, mat] of [
    [asphalt, asphaltMat],
    [walk, walkMat],
    [brick, brickMat],
    [dashes, dashMat],
    [zebras, zebraMat],
  ] as const) {
    const mesh = meshOf(b, mat, false, true)
    if (mesh) objects.push(mesh)
  }

  const brickWalls = bucket()
  const concreteWalls = bucket()
  const tileWalls = bucket()
  const roofs: THREE.Mesh[] = []
  const roofMat = pbrSurface(assets.materials["worn-concrete"], {
    color: "#7a7e82",
    repeatX: 0.25,
    repeatY: 0.25,
    normalScale: 0.8,
    doubleSide: true,
  })

  const spawn = map.spawn
  let modelBuildings = 0
  let shopFronts = 0
  let ledPlaced = false

  for (const b of map.buildings) {
    if (b.name.includes("地下街") || b.pts.length < 3) continue
    const low = b.name.includes("停車場") || b.kind === "parking"
    const isRedHouse = b.name.includes("紅樓")
    const isLandmark = isRedHouse || b.name.includes("中山堂")
    const height = low ? 3.2 : Math.max(isRedHouse ? 8.5 : 7.5, Math.min(36, b.levels) * 3.2)
    const obb = orientedBox(b.pts)

    if (!isLandmark && !low && obb && obb.width >= 4.2 && obb.depth >= 4.0 && obb.width <= 46 && obb.depth <= 38) {
      const road = nearestRoad(map, obb.ox, obb.oz)
      let yaw = obb.yaw
      if (road) {
        const toRoadX = road.px - obb.ox
        const toRoadZ = road.pz - obb.oz
        const dot = toRoadX * obb.nx + toRoadZ * obb.nz
        if (dot < 0) yaw += Math.PI
      }

      const dSpawn = Math.hypot(obb.ox - spawn.x, obb.oz - spawn.z)
      const use3D = dSpawn < 130 && modelBuildings < 92
      if (use3D) {
        const slots = obb.width > obb.depth * 1.95 && obb.width >= 14 ? Math.min(3, Math.round(obb.width / 10.5)) : 1
        const slotW = (obb.width * 0.94) / slots
        const fitD = obb.depth * 0.92
        for (let s = 0; s < slots; s++) {
          const offset = (s - (slots - 1) / 2) * slotW
          const px = obb.ox + obb.tx * offset
          const pz = obb.oz + obb.tz * offset
          const pick = hash(`${b.id}:${s}`)
          let slug: string
          if (slotW < 7.2 && height < 11) slug = "noodle-shop"
          else if (b.kind === "commercial" || b.kind === "retail" || b.kind === "office" || b.kind === "hotel") {
            slug = pick > 0.42 ? "mixed-tenant-block" : pick > 0.18 ? "apartment-block" : "corner-shop-block"
          } else if (height >= 16) {
            slug = pick > 0.48 ? "mixed-tenant-block" : "apartment-block"
          } else {
            slug = pick > 0.52 ? "korean-villa-block" : pick > 0.24 ? "mixed-tenant-block" : "corner-shop-block"
          }
          const hTarget = slug === "noodle-shop" ? Math.min(10.5, height) : slug === "corner-shop-block" ? Math.min(16, height) : height
          const block = fitBuildingModel(assets, slug, px, pz, slotW, fitD, hTarget, yaw)
          if (dSpawn > 52) {
            block.traverse((o) => {
              if (o instanceof THREE.Mesh) o.castShadow = false
            })
          }
          objects.push(block)
          modelBuildings++
        }

        if (!ledPlaced && dSpawn < 55 && height >= 11 && obb.width >= 8) {
          const led = cloneStatic(assets.models["giant-led-screen-corner"])
          led.position.set(
            obb.ox + obb.nx * (obb.depth * 0.46) + obb.tx * (obb.width * 0.36),
            4.6,
            obb.oz + obb.nz * (obb.depth * 0.46) + obb.tz * (obb.width * 0.36),
          )
          led.rotation.y = yaw - Math.PI / 4
          led.scale.setScalar(0.75)
          objects.push(led)
          ledPlaced = true
        }
        continue
      }
    }

    const bucketRef = isRedHouse || b.palette === "brick" ? brickWalls : b.palette === "colonial" || b.kind === "public" ? tileWalls : concreteWalls
    addPolyWalls(bucketRef, b.pts, 0, height, 2.8)
    const roof = roofMesh(b.pts, height + 0.04, roofMat)
    if (roof) roofs.push(roof)

    if (obb && !isRedHouse && !low && shopFronts < 28 && obb.edge.len >= 6.5) {
      const front = cloneStatic(assets.models["housing-facade-shop"])
      const mx = (obb.edge.ax + obb.edge.bx) / 2 + obb.nx * 0.6
      const mz = (obb.edge.az + obb.edge.bz) / 2 + obb.nz * 0.6
      front.position.set(mx, 0, mz)
      front.rotation.y = obb.yaw
      objects.push(front)
      shopFronts++
    }
    if (obb && !low && height > 10 && hash(b.id + ":wt") > 0.55) {
      const wt = cloneStatic(assets.models["roof-water-tower"])
      wt.scale.setScalar(0.55)
      wt.position.set(obb.ox, height, obb.oz)
      objects.push(wt)
    }
  }

  const brickWallMat = pbrSurface(assets.materials["red-brick"], { color: "#b66856", normalScale: 1.1, doubleSide: true })
  const concreteWallMat = pbrSurface(assets.materials["worn-concrete"], { color: "#c8c4ba", normalScale: 0.9, doubleSide: true })
  const tileWallMat = pbrSurface(assets.materials["ceramic-tiles"], { color: "#dfd8c8", normalScale: 0.85, doubleSide: true })
  for (const [b, m] of [
    [brickWalls, brickWallMat],
    [concreteWalls, concreteWallMat],
    [tileWalls, tileWallMat],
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

  const plates = ["漢中街", "成都路", "峨眉街", "武昌街一段", "中華路一段", "昆明街", "寶慶路", "衡陽路", "西寧南路", "漢口街一段", "內江街", "康定路"]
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
    plate.position.set(mid[0] + nx * (road.width * 0.48), 0, mid[1] + nz * (road.width * 0.48))
    plate.rotation.y = yaw
    objects.push(plate)
  }

  const named = ["7-Eleven", "7-ELEVEN", "全家", "萊爾富", "阿宗", "老天祿", "西門紅樓", "中山堂", "喜滿客", "秀泰", "誠品", "麥當勞", "星巴克", "屈臣氏", "金峰", "派出所", "鼎泰豐", "捷運", "永和", "頂呱呱", "麵線", "冰", "茶", "滷味", "燒肉", "火鍋", "拉麵", "咖啡", "旅店"]
  const accents = ["#b82834", "#d99b26", "#167a63", "#224ea8", "#a8336a", "#262a30"]
  const seen = new Set<string>()
  const sortedPlaces = [...map.places].sort(
    (a, b) => Math.hypot(a.x - spawn.x, a.z - spawn.z) - Math.hypot(b.x - spawn.x, b.z - spawn.z),
  )
  let signs = 0
  for (const p of sortedPlaces) {
    if (signs >= 36) break
    if (p.cat === "home") continue
    const nearCore = Math.hypot(p.x - spawn.x, p.z - spawn.z) < 65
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
      const shift = Math.min(d * 0.45, 2.2)
      sx += (dx / d) * shift
      sz += (dz / d) * shift
    }
    board.position.set(sx, p.cat === "landmark" ? 5.8 : 4.65, sz)
    if (road) board.lookAt(road.px, board.position.y, road.pz)
    objects.push(board)
    signs++
  }

  let exits = 0
  for (const p of map.places) {
    if (exits >= 4 || !p.name.includes("捷運")) continue
    exits++
    const canopy = cloneStatic(assets.models["station-entrance-canopy"])
    canopy.scale.setScalar(0.68)
    canopy.position.set(p.x, 0, p.z)
    const road = nearestRoad(map, p.x, p.z)
    if (road) canopy.rotation.y = road.yaw
    objects.push(canopy)
  }

  let treeN = 0
  let lampN = 0
  let signalN = 0
  let propN = 0
  let bladeN = 0
  for (const road of map.roads) {
    const ped = road.kind === "pedestrian" || road.kind === "living_street"
    const major = road.kind === "primary" || road.kind === "secondary"
    if (!ped && !major && road.kind !== "residential") continue
    for (let i = 0; i < road.pts.length - 1; i++) {
      const a = road.pts[i]
      const b = road.pts[i + 1]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (len < 13) continue
      const dx = b[0] - a[0]
      const dz = b[1] - a[1]
      const nx = -dz / len
      const nz = dx / len
      const yaw = Math.atan2(dx, dz)
      const edgeOff = road.width * 0.46 + 0.35

      if (treeN < 34 && len > 15 && (ped || major)) {
        const x = a[0] + dx * 0.5 + nx * edgeOff
        const z = a[1] + dz * 0.5 + nz * edgeOff
        const treeSlug = treeN % 3 === 0 ? "ginkgo-tree" : "plane-tree"
        const tree = cloneStatic(assets.models[treeSlug])
        const targetH = treeSlug === "ginkgo-tree" ? 7.8 : 7.2
        const sc = (targetH / Math.max(1, assets.models[treeSlug].size.y)) * (0.88 + (treeN % 3) * 0.1)
        tree.scale.setScalar(sc)
        tree.position.set(x, 0, z)
        tree.rotation.y = hash(`tree:${treeN}`) * Math.PI * 2
        objects.push(tree)
        treeN++
      }

      if (lampN < 36 && (major || ped)) {
        const x = a[0] + dx * 0.28 - nx * edgeOff
        const z = a[1] + dz * 0.28 - nz * edgeOff
        const lamp = cloneStatic(assets.models["city-street-lamp"])
        lamp.scale.setScalar(0.74)
        lamp.position.set(x, 0, z)
        lamp.rotation.y = yaw + Math.PI / 2
        objects.push(lamp)
        const dSpawn = Math.hypot(x - spawn.x, z - spawn.z)
        if (lamps.length < 3 && dSpawn < 36) {
          const light = new THREE.PointLight("#ffd6a3", 0, 26, 1.6)
          light.position.set(x + nx * 1.4, 6.2, z + nz * 1.4)
          lamps.push(light)
          objects.push(light)
        }
        lampN++
      }

      if (major && signalN < 12 && i % 4 === 0) {
        const sig = cloneStatic(assets.models["horizontal-traffic-signal"])
        sig.position.set(a[0] + nx * (road.width * 0.45), 0, a[1] + nz * (road.width * 0.45))
        sig.rotation.y = yaw + Math.PI / 2
        objects.push(sig)
        signalN++
      }

      if (ped && propN < 28 && len > 14) {
        const px = a[0] + dx * 0.72 + nx * (road.width * 0.42)
        const pz = a[1] + dz * 0.72 + nz * (road.width * 0.42)
        const kind = propN % 4
        if (kind === 0) {
          const planter = cloneStatic(assets.models["concrete-planter"])
          planter.position.set(px, 0, pz)
          planter.rotation.y = yaw
          objects.push(planter)
        } else if (kind === 1) {
          const sign = cloneStatic(assets.models["a-frame-chalkboard-sign"])
          sign.position.set(px, 0, pz)
          sign.rotation.y = yaw + 0.4
          objects.push(sign)
        } else if (kind === 2) {
          const bin = cloneStatic(assets.models["city-litter-bin"])
          bin.position.set(px, 0, pz)
          bin.rotation.y = yaw
          objects.push(bin)
        } else {
          const bol = cloneStatic(assets.models["black-steel-street-bollard"])
          bol.position.set(px, 0, pz)
          objects.push(bol)
        }
        propN++
      }

      if (ped && bladeN < 18 && len > 14) {
        const bx = a[0] + dx * 0.4 - nx * (road.width * 0.52)
        const bz = a[1] + dz * 0.4 - nz * (road.width * 0.52)
        const blade = cloneStatic(assets.models[bladeN % 2 === 0 ? "blade-sign-large" : "blade-sign-small"])
        blade.position.set(bx, 4.2 + (bladeN % 3) * 0.7, bz)
        blade.rotation.y = yaw + Math.PI / 2
        objects.push(blade)
        bladeN++
      }
    }
  }

  const parkedColors = [0xd9483b, 0xebedf0, 0x2c343e, 0x3b6ea5, 0x4b6352, 0xc7a048]
  let parkedN = 0
  for (const road of map.roads) {
    if (road.kind === "primary" || parkedN >= 22) continue
    for (let i = 0; i < road.pts.length - 1 && parkedN < 22; i++) {
      const a = road.pts[i]
      const b = road.pts[i + 1]
      if (Math.hypot(a[0] - spawn.x, a[1] - spawn.z) > 95) continue
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (len < 16) continue
      const dx = (b[0] - a[0]) / len
      const dz = (b[1] - a[1]) / len
      const nx = -dz
      const nz = dx
      const yaw = Math.atan2(dx, dz)
      const count = Math.min(2, Math.floor(len / 10))
      for (let r = 0; r < count && parkedN < 22; r++) {
        const t = (r + 0.7) / (count + 0.8)
        const x = a[0] + dx * len * t + nx * (road.width * 0.37)
        const z = a[1] + dz * len * t + nz * (road.width * 0.37)
        const sco = cloneStatic(assets.models["motor-scooter-lod2"], parkedColors[parkedN % parkedColors.length])
        sco.position.set(x, 0, z)
        sco.rotation.y = yaw + Math.PI / 2 + (hash(`pk:${parkedN}`) - 0.5) * 0.2
        objects.push(sco)
        parkedN++
      }
    }
  }

  return { objects, wetMats, lamps, signMats }
}

export function makeScooter(assets: AssetBank, color: number, delivery = false, lightLod = false): THREE.Group {
  const slug = delivery ? "delivery-scooter" : lightLod ? "motor-scooter-lod2" : "motor-scooter"
  return cloneStatic(assets.models[slug], color)
}

export function makeCar(assets: AssetBank, color: number, variant = 0): THREE.Group {
  const pool = ["yellow-taxi", "family-sedan", "hatchback", "suv", "police-car"] as const
  const slug = pool[variant % pool.length]
  const tint = slug === "yellow-taxi" || slug === "police-car" ? undefined : color
  return cloneStatic(assets.models[slug], tint)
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

  let ride: THREE.Object3D | null = null
  if (withScooter) {
    const sco = makeScooter(assets, 0x2c343e, role === "外送員", true)
    sco.name = "ride"
    sco.visible = false
    group.add(sco)
    ride = sco
  }

  return { group, mixer, idleAction, walkAction, active: "idle", bones, restY, ride }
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

export function posePerson(rig: PersonRig, dt: number, moving: boolean, riding: boolean) {
  if (rig.ride) rig.ride.visible = riding
  const body = rig.group.getObjectByName("rig")

  if (riding) {
    if (rig.active !== "idle") {
      rig.active = "idle"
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
  const want: "idle" | "walk" = moving ? "walk" : "idle"
  if (want !== rig.active && rig.idleAction && rig.walkAction && rig.idleAction !== rig.walkAction) {
    rig.active = want
    if (want === "walk") {
      rig.walkAction.setEffectiveWeight(1)
      rig.idleAction.setEffectiveWeight(0)
    } else {
      rig.idleAction.setEffectiveWeight(1)
      rig.walkAction.setEffectiveWeight(0)
    }
  }
  rig.mixer.update(dt * (moving ? 1.15 : 1))
}
