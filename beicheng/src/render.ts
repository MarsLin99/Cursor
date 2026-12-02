import * as THREE from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import { circleBlocked, type NavGrid } from "./nav"
import type { Sim } from "./sim"
import type { Agent, GameMap, Player } from "./types"
import { hourOf, livedYears } from "./types"

export interface Vehicle {
  id: string
  kind: "scooter" | "car"
  x: number
  z: number
  yaw: number
  speed: number
  color: number
  ownerId?: string
}

export interface City {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  update(state: { sim: Sim; player: Player; vehicles: Vehicle[]; minute: number }): void
  resize(): void
}

const PALETTE: Record<string, number> = {
  concrete: 0xb7b1a8,
  apt: 0xd9c4a2,
  shop: 0xead8c6,
  hotel: 0x9eb0c4,
  brick: 0x8d3b38,
  colonial: 0xf0e6d4,
  temple: 0xa33b32,
  public: 0xcfc6b8,
}

function ribbon(target: number[], pts: [number, number][], width: number, y: number) {
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0]
    const az = pts[i][1]
    const bx = pts[i + 1][0]
    const bz = pts[i + 1][1]
    const dx = bx - ax
    const dz = bz - az
    const len = Math.hypot(dx, dz) || 1
    const nx = (-dz / len) * width * 0.5
    const nz = (dx / len) * width * 0.5
    target.push(
      ax + nx, y, az + nz,
      ax - nx, y, az - nz,
      bx - nx, y, bz - nz,
      ax + nx, y, az + nz,
      bx - nx, y, bz - nz,
      bx + nx, y, bz + nz,
    )
  }
}

function meshFrom(positions: number[], material: THREE.Material): THREE.Mesh | null {
  if (positions.length < 9) return null
  const geom = new THREE.BufferGeometry()
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  geom.computeVertexNormals()
  return new THREE.Mesh(geom, material)
}

function windowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas")
  c.width = 64
  c.height = 64
  const g = c.getContext("2d")!
  g.fillStyle = "#14161c"
  g.fillRect(0, 0, 64, 64)
  for (let y = 6; y < 64; y += 12) {
    for (let x = 5; x < 64; x += 10) {
      const lit = ((x * 13 + y * 7) % 10) > 3
      g.fillStyle = lit ? ((x + y) % 20 > 10 ? "#ffd7a1" : "#d5e8ff") : "#0c1016"
      g.fillRect(x, y, 6, 8)
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.repeat.set(2, 2)
  return tex
}

function signSprite(text: string, accent: string): THREE.Sprite {
  const c = document.createElement("canvas")
  c.width = 512
  c.height = 128
  const g = c.getContext("2d")!
  g.fillStyle = "rgba(10, 8, 12, 0.9)"
  g.fillRect(0, 0, 512, 128)
  g.fillStyle = accent
  g.fillRect(0, 0, 12, 128)
  g.font = "600 58px 'Noto Sans TC', sans-serif"
  g.fillStyle = "#fff6e8"
  g.textBaseline = "middle"
  g.fillText(text.length > 12 ? `${text.slice(0, 12)}…` : text, 28, 66)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }))
  sprite.scale.set(8.4, 2.1, 1)
  return sprite
}

function makeScooter(color: number): THREE.Group {
  const g = new THREE.Group()
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.32, 1.28),
    new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.2 }),
  )
  body.position.set(0, 0.48, 0)
  const seat = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.1, 0.42),
    new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.8 }),
  )
  seat.position.set(0, 0.68, -0.12)
  const wheel = new THREE.CylinderGeometry(0.18, 0.18, 0.08, 10)
  const wmat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 })
  const w1 = new THREE.Mesh(wheel, wmat)
  const w2 = new THREE.Mesh(wheel, wmat)
  w1.rotation.z = Math.PI / 2
  w2.rotation.z = Math.PI / 2
  w1.position.set(0, 0.18, 0.42)
  w2.position.set(0, 0.18, -0.42)
  g.add(body, seat, w1, w2)
  return g
}

function makeCar(color: number): THREE.Group {
  const g = new THREE.Group()
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.35 })
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.55, 2.7), paint)
  body.position.y = 0.55
  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(1.2, 0.48, 1.3),
    new THREE.MeshStandardMaterial({ color: 0x9fd6ff, roughness: 0.15, metalness: 0.1 }),
  )
  cabin.position.set(0, 1.0, -0.1)
  g.add(body, cabin)
  return g
}

function makePerson(color: string, withScooter: boolean): THREE.Group {
  const g = new THREE.Group()
  const cloth = new THREE.MeshStandardMaterial({ color, roughness: 0.62 })
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.48, 4, 8), cloth)
  body.position.y = 0.86
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.15, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xf0c7a4, roughness: 0.7 }),
  )
  head.position.y = 1.4
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.34, 12),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.04
  g.add(body, head, shadow)
  if (withScooter) {
    const sco = makeScooter(0x20242c)
    sco.position.y = 0
    sco.name = "ride"
    sco.visible = false
    g.add(sco)
  }
  return g
}

function rankRoad(name: string, kind: string): number {
  if (name === "漢中街" || name === "峨眉街" || name === "成都路") return 0
  if (kind === "pedestrian" || kind === "living_street") return 1
  if (kind === "residential" || kind === "tertiary") return 2
  return 3
}

function polygonArea(pts: [number, number][]): number {
  let area = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    area += p[0] * q[1] - q[0] * p[1]
  }
  return Math.abs(area) / 2
}

/** 地下街不要擠出成大樓；過大的基地往中心縮，留出廣場和騎樓。 */
function softenFootprint(b: GameMap["buildings"][number]): [number, number][] | null {
  if (b.name.includes("地下街")) return null
  const area = polygonArea(b.pts)
  const cx = b.pts.reduce((sum, p) => sum + p[0], 0) / b.pts.length
  const cz = b.pts.reduce((sum, p) => sum + p[1], 0) / b.pts.length
  let scale = 0.92
  if (b.name.includes("停車場") || b.kind === "parking") scale = 0.7
  else if (area > 2400) scale = 0.4
  else if (area > 1500) scale = 0.7
  if (scale === 0.92) return b.pts
  return b.pts.map(([x, z]) => [cx + (x - cx) * scale, cz + (z - cz) * scale])
}

export function scatterVehicles(map: GameMap, nav: NavGrid): Vehicle[] {
  const out: Vehicle[] = []
  const colors = [0xf4f4f4, 0x222831, 0xc0392b, 0x16a085, 0xf1c40f, 0x5dade2, 0xe67e22, 0xd4a5ff]
  let scooter = 0
  let car = 0
  const ordered = [...map.roads].sort((a, b) => rankRoad(a.name, a.kind) - rankRoad(b.name, b.kind))
  for (const road of ordered) {
    if (road.kind === "service") continue
    for (let i = 0; i < road.pts.length - 1; i++) {
      const a = road.pts[i]
      const b = road.pts[i + 1]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (len < 16) continue
      const steps = Math.max(1, Math.floor(len / 26))
      for (let s = 1; s <= steps; s++) {
        const t = s / (steps + 1)
        const x = a[0] + (b[0] - a[0]) * t
        const z = a[1] + (b[1] - a[1]) * t
        const nx = -(b[1] - a[1]) / len
        const nz = (b[0] - a[0]) / len
        const side = road.width * 0.28
        const px = x + nx * side
        const pz = z + nz * side
        if (circleBlocked(nav, px, pz, 0.45)) continue
        const yaw = Math.atan2(b[0] - a[0], b[1] - a[1])
        const wantCar = (road.kind === "primary" || road.kind === "secondary") && car < 12
        if (wantCar) {
          out.push({ id: `car-${car}`, kind: "car", x: px, z: pz, yaw, speed: 0, color: colors[car % colors.length] })
          car++
        } else if (scooter < 40 && road.kind !== "primary") {
          out.push({
            id: `sco-${scooter}`,
            kind: "scooter",
            x: px,
            z: pz,
            yaw,
            speed: 0,
            color: colors[(scooter + 2) % colors.length],
          })
          scooter++
        }
      }
    }
  }
  return out
}

export function createCity(canvas: HTMLCanvasElement, map: GameMap, agents: Agent[], vehicles: Vehicle[]): City {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05

  const scene = new THREE.Scene()
  scene.background = new THREE.Color("#14182a")
  scene.fog = new THREE.Fog("#14182a", 40, 210)

  const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 400)
  camera.position.set(map.spawn.x, 8, map.spawn.z + 12)

  const hemi = new THREE.HemisphereLight("#ffe0c2", "#2a3344", 0.7)
  scene.add(hemi)
  const sun = new THREE.DirectionalLight("#fff0dd", 1.35)
  sun.position.set(40, 80, 20)
  scene.add(sun)
  const amb = new THREE.AmbientLight("#ffffff", 0.28)
  scene.add(amb)

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(900, 900),
    new THREE.MeshStandardMaterial({ color: 0xc6b8a4, roughness: 0.95 }),
  )
  ground.rotation.x = -Math.PI / 2
  scene.add(ground)

  const asphalt: number[] = []
  const brick: number[] = []
  const lane: number[] = []
  for (const road of map.roads) {
    const ped = road.kind === "pedestrian" || road.kind === "living_street"
    ribbon(ped ? brick : asphalt, road.pts, road.width, ped ? 0.03 : 0.025)
    if (road.kind === "primary" || road.kind === "secondary") ribbon(lane, road.pts, 0.18, 0.04)
  }
  const asphaltMesh = meshFrom(asphalt, new THREE.MeshStandardMaterial({ color: 0x32363d, roughness: 0.78, metalness: 0.08 }))
  const brickMesh = meshFrom(brick, new THREE.MeshStandardMaterial({ color: 0x7a463f, roughness: 0.9 }))
  const laneMesh = meshFrom(lane, new THREE.MeshBasicMaterial({ color: 0xe7d7a2 }))
  if (asphaltMesh) scene.add(asphaltMesh)
  if (brickMesh) scene.add(brickMesh)
  if (laneMesh) scene.add(laneMesh)

  const windows = windowTexture()
  const buckets = new Map<string, THREE.BufferGeometry[]>()
  for (const b of map.buildings) {
    if (b.pts.length < 3) continue
    const footprint = softenFootprint(b)
    if (!footprint) continue
    try {
      const shape = new THREE.Shape()
      shape.moveTo(footprint[0][0], -footprint[0][1])
      for (let i = 1; i < footprint.length; i++) shape.lineTo(footprint[i][0], -footprint[i][1])
      const low = b.name.includes("停車場") || b.kind === "parking"
      const geom = new THREE.ExtrudeGeometry(shape, {
        depth: low ? 2.4 : Math.max(4, Math.min(26, b.levels) * 3.1),
        bevelEnabled: false,
      })
      geom.rotateX(-Math.PI / 2)
      const pos = geom.attributes.position
      const uv = geom.attributes.uv
      for (let i = 0; i < pos.count; i++) {
        uv.setXY(i, (pos.getX(i) + pos.getZ(i)) * 0.16, pos.getY(i) * 0.22)
      }
      const key = b.palette in PALETTE ? b.palette : "concrete"
      const list = buckets.get(key) ?? []
      list.push(geom)
      buckets.set(key, list)
    } catch {
      /* 略過破面 */
    }
  }
  const buildingMats: THREE.MeshStandardMaterial[] = []
  for (const [key, geoms] of buckets) {
    const merged = mergeGeometries(geoms, false)
    geoms.forEach((g) => g.dispose())
    if (!merged) continue
    const mat = new THREE.MeshStandardMaterial({
      color: PALETTE[key] ?? PALETTE.concrete,
      roughness: 0.82,
      metalness: 0.04,
      emissive: new THREE.Color("#ffc48a"),
      emissiveMap: windows,
      emissiveIntensity: 0.35,
    })
    buildingMats.push(mat)
    scene.add(new THREE.Mesh(merged, mat))
  }

  const signNames = ["7-Eleven", "7-ELEVEN", "全家", "萊爾富", "阿宗", "老天祿", "西門紅樓", "中山堂", "喜滿客", "秀泰", "新光", "誠品", "麥當勞", "星巴克", "楊桃冰", "派出所", "屈臣氏", "金峰", "永和豆漿", "鼎泰豐"]
  let signs = 0
  const seen = new Set<string>()
  for (const p of map.places) {
    if (signs > 42) break
    if (!signNames.some((n) => p.name.includes(n))) continue
    const key = p.name
    if (seen.has(key) && !p.name.includes("7-") && !p.name.includes("全家")) continue
    seen.add(key)
    const accent = p.cat === "convenience" ? "#7dffb3" : p.cat === "food" ? "#ffb703" : "#ff6b8a"
    const sprite = signSprite(p.name, accent)
    sprite.position.set(p.x, 5.6, p.z)
    sprite.scale.set(5.6, 1.4, 1)
    scene.add(sprite)
    signs++
    if (["西門紅樓", "中山堂", "阿宗", "老天祿", "喜滿客"].some((n) => p.name.includes(n))) {
      const light = new THREE.PointLight("#ffb07a", 26, 32, 2)
      light.position.set(p.x, 5, p.z)
      scene.add(light)
    }
  }

  const people = new Map<string, THREE.Group>()
  const grown = new Map<string, THREE.Object3D>()
  for (const a of agents) {
    const sco = a.hasScooter || a.role === "警察"
    const g = makePerson(a.color, sco)
    g.userData.sco = sco
    g.position.set(a.x, 0, a.z)
    scene.add(g)
    people.set(a.id, g)
  }
  const playerMesh = makePerson("#ff2d55", false)
  playerMesh.scale.set(1.05, 1.05, 1.05)
  scene.add(playerMesh)

  const vehicleMeshes = new Map<string, THREE.Group>()
  for (const v of vehicles) {
    const mesh = v.kind === "car" ? makeCar(v.color) : makeScooter(v.color)
    mesh.position.set(v.x, 0, v.z)
    mesh.rotation.y = v.yaw
    scene.add(mesh)
    vehicleMeshes.set(v.id, mesh)
  }

  const rainGeom = new THREE.BufferGeometry()
  const rainCount = 700
  const rainPos = new Float32Array(rainCount * 3)
  for (let i = 0; i < rainCount; i++) {
    rainPos[i * 3] = (Math.random() - 0.5) * 70
    rainPos[i * 3 + 1] = Math.random() * 30
    rainPos[i * 3 + 2] = (Math.random() - 0.5) * 70
  }
  rainGeom.setAttribute("position", new THREE.BufferAttribute(rainPos, 3))
  const rain = new THREE.Points(
    rainGeom,
    new THREE.PointsMaterial({ color: 0xd5e6ff, size: 0.08, transparent: true, opacity: 0.55 }),
  )
  rain.visible = false
  scene.add(rain)
  let clock = 0

  function resize() {
    const w = canvas.clientWidth || window.innerWidth
    const h = canvas.clientHeight || window.innerHeight
    renderer.setSize(w, h, false)
    camera.aspect = w / Math.max(1, h)
    camera.updateProjectionMatrix()
  }

  function update(state: { sim: Sim; player: Player; vehicles: Vehicle[]; minute: number }) {
    clock += 0.016
    const hour = hourOf(state.minute)
    const night = hour >= 17.3 || hour < 5.8
    const dusk = (hour >= 16.1 && hour < 17.3) || (hour >= 5.2 && hour < 6.5)
    const sky = night ? new THREE.Color("#070b16") : dusk ? new THREE.Color("#c45b3e") : new THREE.Color("#8ec7ef")
    scene.background = sky
    if (scene.fog) (scene.fog as THREE.Fog).color.copy(sky)
    hemi.intensity = night ? 0.28 : dusk ? 0.55 : 0.85
    sun.intensity = night ? 0.18 : dusk ? 0.7 : 1.45
    amb.intensity = night ? 0.18 : 0.28
    for (const mat of buildingMats) mat.emissiveIntensity = night ? 1.15 : dusk ? 0.55 : 0.12
    renderer.toneMappingExposure = night ? 1.15 : 1.0

    for (const a of state.sim.agents) {
      const sco = a.hasScooter || a.role === "警察"
      let g = people.get(a.id)
      if (!g || Boolean(g.userData.sco) !== sco) {
        if (g) scene.remove(g)
        g = makePerson(a.color, sco)
        g.userData.sco = sco
        scene.add(g)
        people.set(a.id, g)
      }
      const y = livedYears(a.bornMinute, a.age, state.minute)
      const s = y < 1 ? 0.46 : y < 3 ? 0.58 : y < 6 ? 0.68 : y < 13 ? 0.8 : y < 18 ? 0.92 : 1
      g.scale.set(s, s, s)
      const moving = a.goal?.stage === "go"
      const bob = moving ? Math.sin(clock * (a.riding ? 18 : 10) + a.x) * 0.04 : 0
      g.position.set(a.x, bob, a.z)
      g.rotation.y = a.yaw
      const ride = g.getObjectByName("ride")
      if (ride) {
        ride.visible = a.riding
        g.children[0].position.y = a.riding ? 1.15 : 0.86
        g.children[1].position.y = a.riding ? 1.68 : 1.4
      }
    }

    for (const p of state.sim.places) {
      if (!p.id.startsWith("site-") && !p.id.startsWith("built-")) continue
      const key = `${p.cat}:${p.labor ?? 0}:${p.shut ? 1 : 0}`
      const prev = grown.get(p.id)
      if (prev?.userData.key === key) continue
      if (prev) scene.remove(prev)
      if (p.cat === "site" && p.shut) {
        grown.delete(p.id)
        continue
      }
      const h = p.cat === "site" ? 2.4 + (p.labor ?? 0) * 0.55 : p.cat === "home" ? 9 : p.cat === "landmark" ? 2.6 : 5.5
      const color = p.cat === "site" ? 0xc4a574 : p.cat === "home" ? 0xd7c4a3 : p.cat === "landmark" ? 0xf0d78c : 0xff8fab
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(p.cat === "home" ? 4.2 : 3.2, h, p.cat === "home" ? 4.2 : 3.2),
        new THREE.MeshStandardMaterial({ color, roughness: 0.82 }),
      )
      mesh.position.set(p.x, h / 2, p.z)
      mesh.userData.key = key
      if (p.cat !== "site") {
        const accent = p.cat === "home" ? "#d7c4a3" : p.cat === "landmark" ? "#f0d78c" : "#ff8fab"
        const sprite = signSprite(p.name, accent)
        sprite.position.set(0, h / 2 + 1.6, 0)
        mesh.add(sprite)
      }
      scene.add(mesh)
      grown.set(p.id, mesh)
    }

    const driven = state.player.vehicleId
    for (const v of state.vehicles) {
      const mesh = vehicleMeshes.get(v.id)
      if (!mesh) continue
      mesh.position.set(v.x, 0, v.z)
      mesh.rotation.y = v.yaw
      mesh.visible = true
    }
    const bob = state.player.mode === "foot" && state.player.speed > 0.4 ? Math.sin(clock * 12) * 0.05 : 0
    playerMesh.position.set(state.player.x, state.player.mode === "drive" ? 0.72 : bob, state.player.z)
    playerMesh.rotation.y = state.player.yaw
    if (driven) {
      const mesh = vehicleMeshes.get(driven)
      if (mesh) mesh.visible = true
    }

    rain.visible = state.sim.raining
    if (state.sim.raining) {
      const arr = rainGeom.attributes.position as THREE.BufferAttribute
      for (let i = 0; i < rainCount; i++) {
        let y = arr.getY(i) - 0.45
        if (y < 0) y = 28
        arr.setY(i, y)
        arr.setX(i, state.player.x + (((i * 17) % 70) - 35))
        arr.setZ(i, state.player.z + (((i * 29) % 70) - 35))
      }
      arr.needsUpdate = true
    }
  }

  resize()
  return { renderer, scene, camera, update, resize }
}
