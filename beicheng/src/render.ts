import * as THREE from "three"
import { cloneStatic, loadAssets, type SkyKind } from "./assets"
import { circleBlocked, type NavGrid } from "./nav"
import {
  initVehiclePhysics,
  type CollisionEvent,
  type KnockProp,
  type PhysicsWorld,
  type StaticCircle,
  type VehicleBody,
} from "./physics"
import {
  buildDistrict,
  makeCar,
  makePerson,
  makeScooter,
  posePerson,
  signSprite,
  type PersonRig,
  type VehicleRig,
} from "./scenery"
import type { Sim } from "./sim"
import type { Agent, GameMap, Player } from "./types"
import { hourOf, livedYears } from "./types"

export type Vehicle = VehicleBody

export interface City {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  staticCircles: StaticCircle[]
  knockProps: KnockProp[]
  spawnImpact(ev: CollisionEvent): void
  update(state: {
    sim: Sim
    player: Player
    vehicles: Vehicle[]
    physics: PhysicsWorld
    minute: number
    dt: number
  }): void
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
        const side = road.width * 0.22
        const px = x + nx * side
        const pz = z + nz * side
        const wantCar = (road.kind === "primary" || road.kind === "secondary") && car < 34
        const rad = wantCar ? 1.05 : 0.48
        if (circleBlocked(nav, px, pz, rad)) continue
        if (out.some((o) => Math.hypot(o.x - px, o.z - pz) < (wantCar ? 5.2 : 2.6))) continue
        const yaw = Math.atan2(b[0] - a[0], b[1] - a[1])
        if (wantCar) {
          out.push(
            initVehiclePhysics({
              id: `car-${car}`,
              kind: "car",
              x: px,
              z: pz,
              yaw,
              speed: 0,
              color: carColors[car % carColors.length],
            }),
          )
          car++
        } else if (scooter < 64 && road.kind !== "primary") {
          out.push(
            initVehiclePhysics({
              id: `sco-${scooter}`,
              kind: "scooter",
              x: px,
              z: pz,
              yaw,
              speed: 0,
              color: scooterColors[scooter % scooterColors.length],
            }),
          )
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

interface Spark {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  life: number
  maxLife: number
  r: number
  g: number
  b: number
}

const _tiltAxis = new THREE.Vector3()
const _qTilt = new THREE.Quaternion()
const _qYaw = new THREE.Quaternion()
const _up = new THREE.Vector3(0, 1, 0)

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
  scene.fog = new THREE.FogExp2("#2c3448", 0.0042)

  const camera = new THREE.PerspectiveCamera(48, 1, 0.15, 560)
  camera.position.set(map.spawn.x, 2.4, map.spawn.z + 5.5)

  const hemi = new THREE.HemisphereLight("#c9dcf2", "#5e4e42", 0.95)
  scene.add(hemi)

  const sun = new THREE.DirectionalLight("#ffd9b3", 2.0)
  sun.position.set(map.spawn.x + 28, 34, map.spawn.z + 22)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.camera.near = 2
  sun.shadow.camera.far = 120
  const d = 36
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

  const playerRig = makePerson(assets, "#d63b48", false, "你", "m", 24, "player")
  scene.add(playerRig.group)

  const vehicleRigs = new Map<string, VehicleRig>()
  vehicles.forEach((v, idx) => {
    const rig =
      v.kind === "car"
        ? makeCar(assets, v.color, idx)
        : makeScooter(assets, v.color, idx % 4 === 1 && !v.id.startsWith("sco-start"), !v.id.startsWith("sco-start"))
    rig.root.position.set(v.x, 0, v.z)
    rig.root.rotation.y = v.yaw
    scene.add(rig.root)
    vehicleRigs.set(v.id, rig)
  })

  // 碰撞金屬火花與灰塵粒子池（圓形發光粒子貼圖）
  const sparkCanvas = document.createElement("canvas")
  sparkCanvas.width = 64
  sparkCanvas.height = 64
  const sg = sparkCanvas.getContext("2d")!
  const sGrad = sg.createRadialGradient(32, 32, 2, 32, 32, 30)
  sGrad.addColorStop(0, "rgba(255,255,255,1)")
  sGrad.addColorStop(0.35, "rgba(255,220,130,0.9)")
  sGrad.addColorStop(1, "rgba(255,140,20,0)")
  sg.fillStyle = sGrad
  sg.fillRect(0, 0, 64, 64)
  const sparkTex = new THREE.CanvasTexture(sparkCanvas)

  const MAX_SPARKS = 140
  const sparks: Spark[] = []
  const sparkPos = new Float32Array(MAX_SPARKS * 3)
  const sparkCol = new Float32Array(MAX_SPARKS * 3)
  const sparkGeo = new THREE.BufferGeometry()
  sparkGeo.setAttribute("position", new THREE.BufferAttribute(sparkPos, 3))
  sparkGeo.setAttribute("color", new THREE.BufferAttribute(sparkCol, 3))
  const sparkMesh = new THREE.Points(
    sparkGeo,
    new THREE.PointsMaterial({
      size: 0.28,
      map: sparkTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  )
  sparkMesh.frustumCulled = false
  scene.add(sparkMesh)

  function spawnImpact(ev: CollisionEvent) {
    const count = Math.min(28, Math.max(6, Math.round(ev.intensity * 26)))
    const isMetal = ev.kind === "car-car" || ev.kind === "car-wall"
    for (let i = 0; i < count; i++) {
      if (sparks.length >= MAX_SPARKS) sparks.shift()
      const ang = Math.random() * Math.PI * 2
      const spd = (1.5 + Math.random() * 5.5) * (0.5 + ev.intensity)
      sparks.push({
        x: ev.x + (Math.random() - 0.5) * 0.3,
        y: 0.45 + Math.random() * 0.55,
        z: ev.z + (Math.random() - 0.5) * 0.3,
        vx: Math.cos(ang) * spd,
        vy: 1.8 + Math.random() * 3.8,
        vz: Math.sin(ang) * spd,
        life: 0,
        maxLife: isMetal ? 0.35 + Math.random() * 0.3 : 0.45 + Math.random() * 0.35,
        r: isMetal ? 1.0 : 0.78,
        g: isMetal ? 0.65 + Math.random() * 0.3 : 0.74,
        b: isMetal ? 0.15 : 0.66,
      })
    }
  }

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

  function update(state: {
    sim: Sim
    player: Player
    vehicles: Vehicle[]
    physics: PhysicsWorld
    minute: number
    dt: number
  }) {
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
      scene.fog.density = night ? 0.0068 : dusk ? 0.0042 : golden ? 0.0034 : 0.0026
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
    for (const m of district.windowMats) m.emissiveIntensity = night ? 1.25 : dusk ? 0.85 : golden ? 0.28 : 0.04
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

    // 距離剔除全圖細節街道物件（維持全圖完整同時流暢運作）
    for (const entry of district.cullables) {
      const dx = entry.x - state.player.x
      const dz = entry.z - state.player.z
      entry.obj.visible = dx * dx + dz * dz < entry.maxDist * entry.maxDist
    }

    // 同步可撞倒街道物件的即時物理位置與傾倒角度
    for (const prop of state.physics.props) {
      if (!prop.knocked) continue
      const mesh = district.propMeshes.get(prop.id)
      if (!mesh) continue
      mesh.position.set(prop.x, 0, prop.z)
      _tiltAxis.set(prop.tiltDirZ, 0, -prop.tiltDirX).normalize()
      _qTilt.setFromAxisAngle(_tiltAxis, prop.tilt)
      _qYaw.setFromAxisAngle(_up, prop.yaw)
      mesh.quaternion.copy(_qTilt).multiply(_qYaw)
    }

    // 同步市民（含被車撞飛倒地與起身動畫）
    for (const a of state.sim.agents) {
      const sco = a.hasScooter || a.role === "警察"
      let rig = people.get(a.id)
      if (!rig || Boolean(rig.group.userData.sco) !== sco) {
        if (rig) scene.remove(rig.group)
        rig = makePerson(assets, a.color, sco, a.role, a.sex, a.age, a.id)
        rig.group.userData.sco = sco
        scene.add(rig.group)
        people.set(a.id, rig)
      }
      const dx = a.x - state.player.x
      const dz = a.z - state.player.z
      const near = dx * dx + dz * dz < 82 * 82
      rig.group.visible = near
      if (!near) continue
      const y = livedYears(a.bornMinute, a.age, state.minute)
      const ageScale = y < 1 ? 0.42 : y < 3 ? 0.55 : y < 6 ? 0.68 : y < 13 ? 0.82 : y < 18 ? 0.93 : 1
      rig.group.scale.set(ageScale * rig.widthScale, ageScale * rig.heightScale, ageScale * rig.widthScale)
      const imp = state.physics.agentImpacts.get(a.id)
      const moving = !imp && a.goal?.stage === "go"
      rig.group.position.set(a.x, 0, a.z)
      const targetYaw = imp ? imp.fallYaw : a.yaw
      if (Number.isNaN(rig.visualYaw)) {
        rig.visualYaw = targetYaw
      } else {
        let diff = targetYaw - rig.visualYaw
        while (diff > Math.PI) diff -= Math.PI * 2
        while (diff < -Math.PI) diff += Math.PI * 2
        rig.visualYaw += diff * (1 - Math.exp(-dt * (imp ? 18 : 10)))
      }
      rig.group.rotation.y = rig.visualYaw
      posePerson(rig, dt, moving, !imp && a.riding, imp ? imp.fall : 0)
    }

    // 動態城市建設建築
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

    // 同步所有車輛（位置、懸吊俯仰晃動、機車翻倒、車輪轉動、前輪轉向、車頭燈與煞車燈！）
    let activeVehicle: Vehicle | null = null
    for (const v of state.vehicles) {
      if (v.id === state.player.vehicleId) activeVehicle = v
      const rig = vehicleRigs.get(v.id)
      if (!rig) continue
      const dx = v.x - state.player.x
      const dz = v.z - state.player.z
      const near = v.id === state.player.vehicleId || dx * dx + dz * dz < 75 * 75
      rig.root.visible = near
      if (!near) continue

      rig.root.position.set(v.x, 0, v.z)
      rig.root.rotation.y = v.yaw

      const tipAngle = v.kind === "scooter" ? v.tipped * v.tipSide * 1.32 : 0
      rig.body.position.set(0, Math.max(0, v.bounce + v.tipped * 0.24), 0)
      rig.body.rotation.set(v.pitch, 0, v.roll + tipAngle)

      for (const w of rig.wheels) {
        w.rotation.x = v.wheelSpin
      }
      for (const sn of rig.steerNodes) {
        sn.rotation.y = -v.steer
      }
      if (rig.fork) {
        rig.fork.rotation.y = -v.steer * 0.85
      }

      const active = v.id === state.player.vehicleId
      const headPower = active ? (night || dusk ? 2.6 : 0.9) : night ? 0.35 : 0.05
      const brakePower = active && v.braking ? 3.4 : active ? 0.85 : night ? 0.22 : 0.04
      for (const hm of rig.headlightMats) hm.emissiveIntensity = headPower
      for (const bm of rig.brakeMats) bm.emissiveIntensity = brakePower
    }

    // 玩家人物顯示與姿勢：
    // 坐進密閉玻璃汽車時隱藏人物（頭絕不穿出車頂！）；騎乘機車時完整同步車身傾斜與懸吊晃動！
    const driving = state.player.mode === "drive" && activeVehicle !== null
    const inCar = driving && activeVehicle?.kind === "car"
    const onScooter = driving && activeVehicle?.kind === "scooter"

    playerRig.group.visible = !inCar
    if (!inCar) {
      playerRig.group.position.set(
        state.player.x,
        onScooter && activeVehicle ? Math.max(0, activeVehicle.bounce) : 0,
        state.player.z,
      )
      playerRig.group.rotation.set(
        onScooter && activeVehicle ? activeVehicle.pitch : 0,
        state.player.yaw,
        onScooter && activeVehicle ? activeVehicle.roll : 0,
      )
      posePerson(
        playerRig,
        dt,
        !driving && state.player.speed > 0.25,
        onScooter,
        0,
        state.player.speed / 5.5,
      )
    }

    // 更新碰撞火花與灰塵粒子
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i]
      s.life += dt
      if (s.life >= s.maxLife) {
        sparks.splice(i, 1)
        continue
      }
      s.vy -= 9.8 * dt
      s.x += s.vx * dt
      s.y = Math.max(0.05, s.y + s.vy * dt)
      s.z += s.vz * dt
      s.vx *= Math.exp(-2.2 * dt)
      s.vz *= Math.exp(-2.2 * dt)
    }
    for (let i = 0; i < MAX_SPARKS; i++) {
      if (i < sparks.length) {
        const s = sparks[i]
        const fade = 1 - s.life / s.maxLife
        sparkPos[i * 3] = s.x
        sparkPos[i * 3 + 1] = s.y
        sparkPos[i * 3 + 2] = s.z
        sparkCol[i * 3] = s.r * fade
        sparkCol[i * 3 + 1] = s.g * fade
        sparkCol[i * 3 + 2] = s.b * fade
      } else {
        sparkPos[i * 3] = 0
        sparkPos[i * 3 + 1] = -100
        sparkPos[i * 3 + 2] = 0
      }
    }
    sparkGeo.attributes.position.needsUpdate = true
    sparkGeo.attributes.color.needsUpdate = true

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
  return {
    renderer,
    scene,
    camera,
    staticCircles: district.staticCircles,
    knockProps: district.knockProps,
    spawnImpact,
    update,
    resize,
    draw,
  }
}
