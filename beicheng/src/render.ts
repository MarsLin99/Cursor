import * as THREE from "three"
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js"
import { RenderPass } from "three/addons/postprocessing/RenderPass.js"
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js"
import { OutputPass } from "three/addons/postprocessing/OutputPass.js"
import { circleBlocked, type NavGrid } from "./nav"
import { buildDistrict, makeCar, makePerson, makeScooter, posePerson, signSprite } from "./scenery"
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

function nightEnv(): THREE.Texture {
  const c = document.createElement("canvas")
  c.width = 512
  c.height = 256
  const g = c.getContext("2d")!
  const sky = g.createLinearGradient(0, 0, 0, 256)
  sky.addColorStop(0, "#0a1020")
  sky.addColorStop(0.45, "#1a1430")
  sky.addColorStop(0.72, "#3a2048")
  sky.addColorStop(1, "#ff7a4a")
  g.fillStyle = sky
  g.fillRect(0, 0, 512, 256)
  for (const [x, col] of [
    [60, "#ff2d55"],
    [140, "#ffb703"],
    [230, "#3a86ff"],
    [320, "#06d6a0"],
    [400, "#e85aad"],
    [470, "#ff6b35"],
  ] as const) {
    const glow = g.createRadialGradient(x, 180, 4, x, 180, 70)
    glow.addColorStop(0, col)
    glow.addColorStop(1, "rgba(0,0,0,0)")
    g.fillStyle = glow
    g.fillRect(x - 70, 110, 140, 140)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.mapping = THREE.EquirectangularReflectionMapping
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export function createCity(canvas: HTMLCanvasElement, map: GameMap, agents: Agent[], vehicles: Vehicle[]): City {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6))
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05

  const scene = new THREE.Scene()
  scene.background = new THREE.Color("#0c1018")
  scene.fog = new THREE.FogExp2("#0c1018", 0.012)

  const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 500)
  camera.position.set(map.spawn.x, 5.5, map.spawn.z + 9)

  const hemi = new THREE.HemisphereLight("#d7e6f5", "#3a332c", 0.72)
  scene.add(hemi)
  const sun = new THREE.DirectionalLight("#fff0dd", 1.35)
  sun.position.set(40, 80, 20)
  scene.add(sun)
  const amb = new THREE.AmbientLight("#fff4e8", 0.32)
  scene.add(amb)
  const fill = new THREE.DirectionalLight("#ff9a6a", 0.15)
  fill.position.set(-20, 12, -10)
  scene.add(fill)

  const env = nightEnv()
  scene.environment = env

  const district = buildDistrict(map)
  for (const object of district.objects) scene.add(object)
  const buildingMats = district.facadeMats
  const skyMat = district.sky.material as THREE.MeshBasicMaterial

  const composer = new EffectComposer(renderer)
  composer.addPass(new RenderPass(scene, camera))
  const bloom = new UnrealBloomPass(new THREE.Vector2(canvas.clientWidth || 1, canvas.clientHeight || 1), 0.28, 0.4, 0.88)
  composer.addPass(bloom)
  composer.addPass(new OutputPass())

  const people = new Map<string, THREE.Group>()
  const grown = new Map<string, THREE.Object3D>()
  for (const a of agents) {
    const sco = a.hasScooter || a.role === "警察"
    const g = makePerson(a.color, sco, a.role)
    g.userData.sco = sco
    g.position.set(a.x, 0, a.z)
    scene.add(g)
    people.set(a.id, g)
  }
  const playerMesh = makePerson("#ff2d55", false, "你")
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
    composer.setSize(w, h)
    bloom.setSize(w, h)
    camera.aspect = w / Math.max(1, h)
    camera.updateProjectionMatrix()
  }

  function draw() {
    composer.render()
  }

  function update(state: { sim: Sim; player: Player; vehicles: Vehicle[]; minute: number }) {
    clock += 0.016
    const hour = hourOf(state.minute)
    const night = hour >= 17.3 || hour < 5.8
    const dusk = (hour >= 16.1 && hour < 17.3) || (hour >= 5.2 && hour < 6.5)
    const sky = night ? new THREE.Color("#0a0e18") : dusk ? new THREE.Color("#e38a62") : new THREE.Color("#c5e4f6")
    scene.background = sky
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.copy(sky)
      scene.fog.density = night ? 0.014 : dusk ? 0.01 : 0.006
    }
    skyMat.map = night ? district.skies.night : dusk ? district.skies.dusk : district.skies.day
    skyMat.needsUpdate = true
    hemi.intensity = night ? 0.28 : dusk ? 0.55 : 0.85
    sun.intensity = night ? 0.12 : dusk ? 0.7 : 1.45
    amb.intensity = night ? 0.22 : dusk ? 0.32 : 0.28
    fill.intensity = night ? 0.35 : dusk ? 0.2 : 0.05
    for (const mat of buildingMats) {
      mat.emissive.set(night ? "#ffb070" : "#ffffff")
      mat.emissiveIntensity = night ? 0.95 : dusk ? 0.4 : 0.08
    }
    for (const mat of district.wetMats) {
      mat.roughness = night ? 0.18 : 0.7
      mat.metalness = night ? 0.62 : 0.05
      mat.envMapIntensity = night ? 1.45 : 0.35
    }
    for (const lamp of district.lamps) lamp.intensity = night ? 18 : dusk ? 5 : 0
    for (const neon of district.neonLights) neon.intensity = night ? 22 : dusk ? 6 : 0
    bloom.strength = night ? 0.38 : dusk ? 0.22 : 0.08
    bloom.threshold = night ? 0.86 : 0.92
    renderer.toneMappingExposure = night ? 1.08 : 1.02

    for (const a of state.sim.agents) {
      const sco = a.hasScooter || a.role === "警察"
      let g = people.get(a.id)
      if (!g || Boolean(g.userData.sco) !== sco) {
        if (g) scene.remove(g)
        g = makePerson(a.color, sco, a.role)
        g.userData.sco = sco
        scene.add(g)
        people.set(a.id, g)
      }
      const y = livedYears(a.bornMinute, a.age, state.minute)
      const s = y < 1 ? 0.46 : y < 3 ? 0.58 : y < 6 ? 0.68 : y < 13 ? 0.8 : y < 18 ? 0.92 : 1
      g.scale.set(s, s, s)
      const moving = a.goal?.stage === "go"
      const bob = moving && !a.riding ? Math.abs(Math.sin(clock * 8 + a.x)) * 0.03 : 0
      g.position.set(a.x, bob, a.z)
      g.rotation.y = a.yaw
      posePerson(g, clock + a.x, moving, a.riding)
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
    const driving = state.player.mode === "drive"
    const bob = !driving && state.player.speed > 0.4 ? Math.abs(Math.sin(clock * 8)) * 0.03 : 0
    playerMesh.position.set(state.player.x, driving ? 0.02 : bob, state.player.z)
    playerMesh.rotation.y = state.player.yaw
    posePerson(playerMesh, clock, !driving && state.player.speed > 0.4, driving)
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
  return { renderer, scene, camera, update, resize, draw }
}
