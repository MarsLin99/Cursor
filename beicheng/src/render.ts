import * as THREE from "three"
import { cloneStatic, loadAssets, type SkyKind } from "./assets"
import { circleBlocked, type NavGrid } from "./nav"
import { buildDistrict, makeCar, makePerson, makeScooter, posePerson, signSprite, type PersonRig } from "./scenery"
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
  update(state: { sim: Sim; player: Player; vehicles: Vehicle[]; minute: number; dt: number }): void
  resize(): void
  draw(): void
}

function rankRoad(name: string, kind: string): number {
  if (name === "漢中街" || name === "峨眉街" || name === "成都路") return 0
  if (kind === "pedestrian" || kind === "living_street") return 1
  if (kind === "residential" || kind === "tertiary") return 2
  return 3
}

export function scatterVehicles(map: GameMap, nav: NavGrid): Vehicle[] {
  const out: Vehicle[] = []
  const carColors = [0xe8eaed, 0x2c323b, 0x7a838e, 0x1f3a5f, 0x7c2529, 0x3b4d3e]
  const scooterColors = [0xc94238, 0xe8eaed, 0x2a313b, 0x335c85, 0x4b6355, 0xc79b3b, 0x6c4c70]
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
        const wantCar = (road.kind === "primary" || road.kind === "secondary") && car < 16
        if (wantCar) {
          out.push({ id: `car-${car}`, kind: "car", x: px, z: pz, yaw, speed: 0, color: carColors[car % carColors.length] })
          car++
        } else if (scooter < 36 && road.kind !== "primary") {
          out.push({
            id: `sco-${scooter}`,
            kind: "scooter",
            x: px,
            z: pz,
            yaw,
            speed: 0,
            color: scooterColors[scooter % scooterColors.length],
          })
          scooter++
        }
      }
    }
  }
  return out
}

function skyForHour(hour: number): SkyKind {
  if (hour >= 18.7 || hour < 5.2) return "night"
  if (hour >= 17.15 || hour < 6.4) return "dusk"
  if (hour >= 15.8 || hour < 7.6) return "golden"
  return "day"
}

export async function createCity(
  canvas: HTMLCanvasElement,
  map: GameMap,
  agents: Agent[],
  vehicles: Vehicle[],
  onProgress?: (ratio: number) => void,
): Promise<City> {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
  renderer.setSize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight, false)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.24
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true

  const assets = await loadAssets(renderer, onProgress)

  const scene = new THREE.Scene()
  scene.fog = new THREE.FogExp2("#2c3448", 0.0046)

  const camera = new THREE.PerspectiveCamera(48, 1, 0.15, 500)
  camera.position.set(map.spawn.x, 2.4, map.spawn.z + 5.5)

  const hemi = new THREE.HemisphereLight("#c9dcf2", "#5e4e42", 0.95)
  scene.add(hemi)

  const sun = new THREE.DirectionalLight("#ffd9b3", 2.0)
  sun.position.set(map.spawn.x + 28, 34, map.spawn.z + 22)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.camera.near = 2
  sun.shadow.camera.far = 120
  const d = 34
  sun.shadow.camera.left = -d
  sun.shadow.camera.right = d
  sun.shadow.camera.top = d
  sun.shadow.camera.bottom = -d
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.03
  scene.add(sun)
  scene.add(sun.target)

  const district = buildDistrict(map, assets)
  for (const object of district.objects) scene.add(object)

  const people = new Map<string, PersonRig>()
  const grown = new Map<string, THREE.Object3D>()
  for (const a of agents) {
    const sco = a.hasScooter || a.role === "警察"
    const rig = makePerson(assets, a.color, sco, a.role, a.sex, a.age)
    rig.group.userData.sco = sco
    rig.group.position.set(a.x, 0, a.z)
    scene.add(rig.group)
    people.set(a.id, rig)
  }

  const playerRig = makePerson(assets, "#d63b48", false, "你", "m", 24)
  scene.add(playerRig.group)

  const vehicleMeshes = new Map<string, THREE.Group>()
  vehicles.forEach((v, idx) => {
    const mesh =
      v.kind === "car"
        ? makeCar(assets, v.color, idx)
        : makeScooter(assets, v.color, idx % 4 === 1 && !v.id.startsWith("sco-start"), !v.id.startsWith("sco-start"))
    mesh.position.set(v.x, 0, v.z)
    mesh.rotation.y = v.yaw
    scene.add(mesh)
    vehicleMeshes.set(v.id, mesh)
  })

  const rainGeom = new THREE.BufferGeometry()
  const rainCount = 800
  const rainPos = new Float32Array(rainCount * 3)
  for (let i = 0; i < rainCount; i++) {
    rainPos[i * 3] = (Math.random() - 0.5) * 65
    rainPos[i * 3 + 1] = Math.random() * 28
    rainPos[i * 3 + 2] = (Math.random() - 0.5) * 65
  }
  rainGeom.setAttribute("position", new THREE.BufferAttribute(rainPos, 3))
  const rain = new THREE.Points(
    rainGeom,
    new THREE.PointsMaterial({ color: 0xd9e6f6, size: 0.06, transparent: true, opacity: 0.45 }),
  )
  rain.visible = false
  scene.add(rain)

  let activeSky: SkyKind | null = null
  let shadowTick = 0
  let lastShadowX = Number.NaN
  let lastShadowZ = Number.NaN

  function resize() {
    const w = canvas.clientWidth || window.innerWidth
    const h = canvas.clientHeight || window.innerHeight
    renderer.setSize(w, h, false)
    camera.aspect = w / Math.max(1, h)
    camera.updateProjectionMatrix()
  }

  function draw() {
    renderer.render(scene, camera)
  }

  function update(state: { sim: Sim; player: Player; vehicles: Vehicle[]; minute: number; dt: number }) {
    const dt = Math.min(0.05, Math.max(0.001, state.dt))
    const hour = hourOf(state.minute)
    const skyKind = skyForHour(hour)
    if (skyKind !== activeSky) {
      activeSky = skyKind
      const pack = assets.skies[skyKind]
      scene.background = pack.background
      scene.environment = pack.environment
    }

    const night = skyKind === "night"
    const dusk = skyKind === "dusk"
    const golden = skyKind === "golden"

    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.set(night ? "#101624" : dusk ? "#2a3146" : golden ? "#9a7c6c" : "#a8bdd0")
      scene.fog.density = night ? 0.0085 : dusk ? 0.0052 : golden ? 0.004 : 0.003
    }

    const sunOffX = night ? -26 : dusk ? -38 : golden ? -36 : 24
    const sunOffY = night ? 32 : dusk ? 15 : golden ? 20 : 52
    const sunOffZ = night ? -18 : dusk ? 24 : golden ? 28 : 22
    sun.position.set(state.player.x + sunOffX, sunOffY, state.player.z + sunOffZ)
    sun.target.position.set(state.player.x, 0, state.player.z)
    sun.target.updateMatrixWorld()

    sun.color.set(night ? "#88a4d4" : dusk ? "#ffab73" : golden ? "#ffcb8a" : "#fff7ea")
    sun.intensity = night ? 0.65 : dusk ? 2.0 : golden ? 2.5 : 2.85
    hemi.color.set(night ? "#506a99" : dusk ? "#9ab5da" : golden ? "#ffd9b5" : "#d8ebff")
    hemi.groundColor.set(night ? "#2c2724" : dusk ? "#5d4d42" : "#665a4e")
    hemi.intensity = night ? 0.65 : dusk ? 0.96 : golden ? 0.85 : 0.85

    scene.environmentIntensity = night ? 0.72 : dusk ? 1.2 : golden ? 1.15 : 1.05
    renderer.toneMappingExposure = night ? 1.14 : dusk ? 1.22 : 1.08

    const litPower = night ? 1.45 : dusk ? 1.05 : golden ? 0.35 : 0.06
    for (const m of assets.litMats) m.emissiveIntensity = litPower
    for (const m of district.signMats) m.emissiveIntensity = night ? 0.9 : dusk ? 0.72 : 0.18
    for (const lamp of district.lamps) lamp.intensity = night ? 48 : dusk ? 32 : 0

    shadowTick++
    if (
      shadowTick % 4 === 1 ||
      Math.hypot(state.player.x - lastShadowX, state.player.z - lastShadowZ) > 0.6
    ) {
      lastShadowX = state.player.x
      lastShadowZ = state.player.z
      renderer.shadowMap.needsUpdate = true
    }

    const wet = state.sim.raining || night
    for (const m of district.wetMats) {
      m.roughness = wet ? 0.52 : 0.92
      m.envMapIntensity = wet ? 1.1 : 0.65
    }

    for (const a of state.sim.agents) {
      const sco = a.hasScooter || a.role === "警察"
      let rig = people.get(a.id)
      if (!rig || Boolean(rig.group.userData.sco) !== sco) {
        if (rig) scene.remove(rig.group)
        rig = makePerson(assets, a.color, sco, a.role, a.sex, a.age)
        rig.group.userData.sco = sco
        scene.add(rig.group)
        people.set(a.id, rig)
      }
      const dx = a.x - state.player.x
      const dz = a.z - state.player.z
      const near = dx * dx + dz * dz < 55 * 55
      rig.group.visible = near
      if (!near) continue
      const y = livedYears(a.bornMinute, a.age, state.minute)
      const s = y < 1 ? 0.42 : y < 3 ? 0.55 : y < 6 ? 0.68 : y < 13 ? 0.82 : y < 18 ? 0.93 : 1
      rig.group.scale.set(s, s, s)
      const moving = a.goal?.stage === "go"
      rig.group.position.set(a.x, 0, a.z)
      rig.group.rotation.y = a.yaw
      posePerson(rig, dt, moving, a.riding)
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
      let obj: THREE.Object3D
      if (p.cat === "landmark") {
        obj = cloneStatic(assets.models["glass-bus-shelter"])
        obj.position.set(p.x, 0, p.z)
      } else if (p.cat === "home") {
        obj = cloneStatic(assets.models["korean-villa-block"])
        obj.scale.setScalar(0.55)
        obj.position.set(p.x, 0, p.z)
      } else if (p.cat === "site") {
        obj = cloneStatic(assets.models["housing-facade-shop"])
        const ratio = Math.min(1, 0.35 + (p.labor ?? 0) * 0.12)
        obj.scale.set(0.65, ratio, 0.65)
        obj.position.set(p.x, 0, p.z)
      } else {
        obj = cloneStatic(assets.models["noodle-shop"])
        obj.scale.setScalar(0.62)
        obj.position.set(p.x, 0, p.z)
      }
      obj.userData.key = key
      if (p.cat !== "site") {
        const accent = p.cat === "home" ? "#d7c4a3" : p.cat === "landmark" ? "#e8c468" : "#d95f76"
        const sprite = signSprite(p.name, accent)
        sprite.position.set(0, p.cat === "landmark" ? 3.5 : 6.2, 0)
        obj.add(sprite)
      }
      scene.add(obj)
      grown.set(p.id, obj)
    }

    for (const v of state.vehicles) {
      const mesh = vehicleMeshes.get(v.id)
      if (!mesh) continue
      const dx = v.x - state.player.x
      const dz = v.z - state.player.z
      const near = v.id === state.player.vehicleId || dx * dx + dz * dz < 65 * 65
      mesh.visible = near
      if (!near) continue
      mesh.position.set(v.x, 0, v.z)
      mesh.rotation.y = v.yaw
    }

    const driving = state.player.mode === "drive"
    playerRig.group.position.set(state.player.x, 0, state.player.z)
    playerRig.group.rotation.y = state.player.yaw
    posePerson(playerRig, dt, !driving && state.player.speed > 0.35, driving)

    rain.visible = state.sim.raining
    if (state.sim.raining) {
      const arr = rainGeom.attributes.position as THREE.BufferAttribute
      for (let i = 0; i < rainCount; i++) {
        let y = arr.getY(i) - 0.55
        if (y < 0) y = 26
        arr.setY(i, y)
        arr.setX(i, state.player.x + (((i * 17) % 65) - 32.5))
        arr.setZ(i, state.player.z + (((i * 29) % 65) - 32.5))
      }
      arr.needsUpdate = true
    }
  }

  resize()
  return { renderer, scene, camera, update, resize, draw }
}
