import { createSoundEngine } from "./audio"
import { memoryLines, mood, talkContent } from "./dialogue"
import { cityLines, ensureCivic, normalizeAgent } from "./life"
import { decodeNav, circleBlocked, nearestFree, tryMove } from "./nav"
import {
  buildPhysicsWorld,
  ensureVehiclePhysics,
  initVehiclePhysics,
  moveWalkerPhysics,
  resolveVehiclePedestrians,
  stepVehicles,
  type PhysicsWorld,
} from "./physics"
import {
  applyChoice,
  buyAt,
  considerSideJob,
  initialMissions,
  noteRideReward,
  refreshObjectives,
  type Mission,
} from "./missions"
import { buildPopulation, loadPlaces, STORY } from "./population"
import * as THREE from "three"
import { createCity, scatterVehicles, type City, type Vehicle } from "./render"
import { agentById, bumpAgent, hornNear, pushMemory, runCatchUp, stepMinutes, type Sim } from "./sim"
import {
  CATCHUP_FROM,
  GAME_SEC_PER_REAL,
  START_MINUTE,
  type GameMap,
  type Place,
  type Player,
  ageText,
  dist,
  formatClock,
  hourOf,
} from "./types"

const SAVE_KEY = "beicheng-save-v1"
const view = document.querySelector<HTMLCanvasElement>("#view")!
const loading = document.querySelector<HTMLElement>("#loading")!
const loadingText = document.querySelector<HTMLElement>("#loading-text")!
const loadingBar = document.querySelector<HTMLElement>("#loading-bar")!
const title = document.querySelector<HTMLElement>("#title")!
const hud = document.querySelector<HTMLElement>("#hud")!
const talk = document.querySelector<HTMLElement>("#talk")!
const journal = document.querySelector<HTMLElement>("#journal")!
const people = document.querySelector<HTMLElement>("#people")!
const mapfull = document.querySelector<HTMLElement>("#mapfull")!
const pause = document.querySelector<HTMLElement>("#pause")!

const keys = new Set<string>()
const joy = { x: 0, y: 0, active: false }
let map: GameMap
let sim: Sim
let city: City
let physics: PhysicsWorld
const sound = createSoundEngine()
let player: Player
let vehicles: Vehicle[] = []
let missions: Mission[] = []
let playing = false
let paused = false
let timeScale = 1
let cameraYaw = 0.0
let camDist = 4.2
let camShake = 0
let playerVx = 0
let playerVz = 0
let dragging = false
let lastX = 0
let bust = 0
let sideTimer = 0
let saveTimer = 0
const hitAt = new Map<string, number>()
const worldVec = new THREE.Vector3()
let freshJson = ""

function $(id: string): HTMLElement {
  const node = document.getElementById(id)
  if (!node) throw new Error(id)
  return node
}

function showLoading(text: string, ratio?: number) {
  loading.hidden = false
  loadingText.textContent = text
  if (ratio !== undefined) loadingBar.style.width = `${Math.round(ratio * 100)}%`
}

function toast(text: string) {
  const box = $("toast")
  const el = document.createElement("div")
  el.className = "toast"
  el.textContent = text
  box.appendChild(el)
  setTimeout(() => el.remove(), 3200)
}

function uiOpen(): boolean {
  return !talk.hidden || !journal.hidden || !people.hidden || !mapfull.hidden || !pause.hidden
}

function snapshot() {
  return {
    v: 2,
    minute: sim.minute,
    alert: sim.alert,
    headlines: sim.headlines,
    arguments: sim.arguments,
    mark: sim.mark,
    agents: sim.agents,
    places: sim.places,
    civic: sim.civic ?? null,
    player,
    vehicles,
    missions,
    cameraYaw,
  }
}

function writeSave() {
  localStorage.setItem(SAVE_KEY, JSON.stringify(snapshot()))
}

function readSave(): ReturnType<typeof snapshot> | null {
  const raw = localStorage.getItem(SAVE_KEY)
  if (!raw) return null
  try {
    const data = JSON.parse(raw) as ReturnType<typeof snapshot>
    if ((data.v !== 1 && data.v !== 2) || !data.agents || !data.player) return null
    return data
  } catch {
    return null
  }
}

function nearestAgent(max = 2.8) {
  let best: (typeof sim.agents)[number] | null = null
  let bestD = max
  for (const a of sim.agents) {
    const d = dist(player, a)
    if (d < bestD) {
      bestD = d
      best = a
    }
  }
  return best
}

function nearestPlace(max = 3.6): Place | null {
  let best: Place | null = null
  let bestD = max
  for (const p of sim.places) {
    if (p.cat === "home") continue
    const d = dist(player, p)
    if (d < bestD) {
      bestD = d
      best = p
    }
  }
  return best
}

function nearestVehicle(max = 4.6): Vehicle | null {
  let best: Vehicle | null = null
  let bestD = max
  for (const v of vehicles) {
    if (v.id === player.vehicleId) continue
    const d = dist(player, v)
    if (d < bestD) {
      bestD = d
      best = v
    }
  }
  return best
}

function updatePrompt() {
  const prompt = $("prompt")
  if (player.mode === "drive") {
    prompt.textContent = player.speed > 1 ? "F 下車　Space 手煞車　H 按喇叭" : "F 下車　E 跟旁邊的人說話"
    return
  }
  const agent = nearestAgent()
  const place = nearestPlace()
  const veh = nearestVehicle()
  if (agent && player.carrying && dist(player, agent) < 2.8) {
    prompt.textContent = `E 把${player.carrying.label}交給${agent.name}，或跟${agent.name}說話`
    return
  }
  if (agent) {
    prompt.textContent = `E 跟${agent.name}說話（${mood(agent)}）`
    return
  }
  if (place && (place.cat === "food" || place.cat === "convenience" || place.cat === "shop")) {
    prompt.textContent = `E 在${place.name}買東西`
    return
  }
  if (veh) {
    prompt.textContent = veh.kind === "car" ? "F 坐進這輛車" : "F 騎上這台機車"
    return
  }
  prompt.textContent = "在西門町走走。路上的人不會停在原地等你。"
}

function updateHud() {
  $("clock").textContent = formatClock(sim.minute)
  const pregnant = sim.agents.filter((a) => a.pregnantUntil != null).length
  $("pop").textContent = `人口 ${sim.agents.length}${pregnant ? `・孕 ${pregnant}` : ""}`
  const hour = hourOf(sim.minute)
  $("weather").textContent = sim.raining ? "下雨" : hour >= 17.3 || hour < 5.5 ? "夜" : hour >= 16.1 ? "傍晚" : "白天"
  $("scale").textContent = timeScale === 1 ? "" : `時間 ×${timeScale}`
  $("money").textContent = `${player.money} 元`
  const stars = Math.round(sim.alert)
  $("wanted").textContent = stars > 0 ? `被注意 ${"●".repeat(stars)}` : ""
  const active = missions.filter((m) => m.status === "active")
  $("objective").textContent = active.map((m) => `${m.title}：${m.objective}`).join("　") || "今晚沒有進行中的任務。去跟人說話。"
  $("ticker").textContent = sim.headlines.at(-1) ?? ""
  $("carry").textContent = player.carrying ? `手上：${player.carrying.label}` : ""
  updatePrompt()
}

function project(x: number, y: number, z: number): { x: number; y: number; behind: boolean } {
  const vec = worldVec.set(x, y, z).project(city.camera)
  return {
    x: (vec.x * 0.5 + 0.5) * view.clientWidth,
    y: (-vec.y * 0.5 + 0.5) * view.clientHeight,
    behind: vec.z > 1,
  }
}

function updateLabels() {
  const root = $("labels")
  root.replaceChildren()
  for (const a of sim.agents) {
    const d = dist(player, a)
    const limit = a.story ? 42 : 14
    if (d > limit) continue
    const p = project(a.x, 2.1, a.z)
    if (p.behind || p.x < 0 || p.y < 0 || p.x > view.clientWidth || p.y > view.clientHeight) continue
    const el = document.createElement("div")
    el.className = "label"
    const name = document.createElement("b")
    name.textContent = a.name
    const sub = document.createElement("span")
    sub.textContent = a.goal?.label ?? "在想下一件事"
    el.append(name, sub)
    el.style.left = `${p.x}px`
    el.style.top = `${p.y}px`
    root.appendChild(el)
  }
}

function drawMap(canvas: HTMLCanvasElement, full: boolean) {
  const ctx = canvas.getContext("2d")
  if (!ctx || !map) return
  const w = canvas.width
  const h = canvas.height
  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = "#16130f"
  ctx.fillRect(0, 0, w, h)
  const b = map.bounds
  const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ)
  const scale = ((full ? 0.9 : 0.82) * Math.min(w, h)) / span
  const ox = (b.minX + b.maxX) / 2
  const oz = (b.minZ + b.maxZ) / 2
  const px = (x: number) => w / 2 + (x - ox) * scale
  const py = (z: number) => h / 2 - (z - oz) * scale
  ctx.lineWidth = full ? 3 : 2
  for (const road of map.roads) {
    ctx.strokeStyle = road.kind === "pedestrian" ? "#a85a52" : road.kind === "primary" ? "#d9d3c8" : "#6d727a"
    ctx.beginPath()
    road.pts.forEach((p, i) => (i ? ctx.lineTo(px(p[0]), py(p[1])) : ctx.moveTo(px(p[0]), py(p[1]))))
    ctx.stroke()
  }
  if (full) {
    ctx.fillStyle = "#d9ccb8"
    ctx.font = "12px 'Noto Sans TC', sans-serif"
    const named = new Set<string>()
    for (const road of map.roads) {
      if (!road.name || road.name.includes("巷") || named.has(road.name)) continue
      named.add(road.name)
      const mid = road.pts[Math.floor(road.pts.length / 2)]
      ctx.fillText(road.name, px(mid[0]), py(mid[1]))
    }
  }
  for (const a of sim.agents) {
    if (a.story || full) {
      ctx.fillStyle = a.story ? a.color : "rgba(255,255,255,0.45)"
      ctx.beginPath()
      ctx.arc(px(a.x), py(a.z), a.story ? 4 : 2, 0, Math.PI * 2)
      ctx.fill()
      if (a.story || (full && dist(player, a) < 80)) {
        ctx.fillStyle = "#fff6e8"
        ctx.font = "11px 'Noto Sans TC', sans-serif"
        ctx.fillText(a.name, px(a.x) + 5, py(a.z) - 5)
      }
    }
  }
  ctx.fillStyle = "#ff2d55"
  ctx.beginPath()
  ctx.moveTo(px(player.x) + Math.sin(player.yaw) * 7, py(player.z) - Math.cos(player.yaw) * 7)
  ctx.lineTo(px(player.x) + Math.cos(player.yaw) * 4, py(player.z) + Math.sin(player.yaw) * 4)
  ctx.lineTo(px(player.x) - Math.cos(player.yaw) * 4, py(player.z) - Math.sin(player.yaw) * 4)
  ctx.fill()
}

function openTalk(id: string) {
  const a = agentById(sim, id)
  if (!a) return
  const content = talkContent(sim, missions, player, a)
  const lines = $("talk-lines")
  lines.replaceChildren()
  for (const line of content.lines) {
    const p = document.createElement("p")
    p.textContent = line
    lines.appendChild(p)
  }
  const needs = $("needs")
  needs.replaceChildren()
  for (const [label, value] of [
    ["餓", a.needs.hunger],
    ["累", a.needs.fatigue],
    ["想人", a.needs.social],
    ["無聊", a.needs.fun],
  ] as const) {
    const meter = document.createElement("div")
    meter.className = "meter"
    const span = document.createElement("span")
    span.textContent = label
    const i = document.createElement("i")
    const b = document.createElement("b")
    b.style.width = `${Math.round(value * 100)}%`
    i.appendChild(b)
    meter.append(span, i)
    needs.appendChild(meter)
  }
  const mem = $("talk-memory")
  mem.replaceChildren()
  for (const line of memoryLines(a)) {
    const li = document.createElement("li")
    li.textContent = line
    mem.appendChild(li)
  }
  const choices = $("talk-choices")
  choices.replaceChildren()
  for (const choice of content.choices) {
    const button = document.createElement("button")
    button.type = "button"
    button.textContent = choice.label
    button.addEventListener("click", () => {
      if (choice.id !== "close") {
        for (const item of applyChoice(sim, missions, player, a.id, choice.id)) toast(item.text)
        refreshObjectives(sim, missions)
      }
      talk.hidden = true
      updateHud()
    })
    choices.appendChild(button)
  }
  talk.hidden = false
}

function openJournal() {
  const list = $("journal-list")
  list.replaceChildren()
  for (const m of missions) {
    if (m.status === "locked" && m.id === "side") continue
    const div = document.createElement("div")
    div.className = "mission"
    const state = document.createElement("em")
    state.className = m.status === "failed" ? "failed" : m.status === "done" ? "done" : ""
    state.textContent = m.status === "active" ? "進行中" : m.status === "done" ? "完成" : m.status === "failed" ? "失敗" : "尚未"
    const titleEl = document.createElement("strong")
    titleEl.textContent = ` ${m.title}`
    const p = document.createElement("p")
    p.textContent = m.status === "failed" ? (m.fail ?? m.detail) : m.status === "active" ? m.objective : m.detail
    div.append(state, titleEl, p)
    list.appendChild(div)
  }
  const news = $("journal-news")
  news.replaceChildren()
  for (const line of sim.headlines.slice(-8)) {
    const li = document.createElement("li")
    li.textContent = line
    news.appendChild(li)
  }
  const cityNews = $("journal-city")
  cityNews.replaceChildren()
  for (const line of cityLines(sim)) {
    const li = document.createElement("li")
    li.textContent = line
    cityNews.appendChild(li)
  }
  journal.hidden = false
}

function openPeople() {
  const list = $("people-list")
  list.replaceChildren()
  const near = [...sim.agents].sort((a, b) => dist(player, a) - dist(player, b)).slice(0, 8)
  for (const a of near) {
    const div = document.createElement("div")
    div.className = "person"
    const titleEl = document.createElement("strong")
    titleEl.textContent = `${a.name}　${mood(a)}　${Math.round(dist(player, a))} 公尺`
    const p = document.createElement("p")
    p.textContent = `${ageText(a.bornMinute, a.age, sim.minute)}，${a.role}。${a.goal?.label ?? "正在決定下一件事。"}`
    div.append(titleEl, p)
    list.appendChild(div)
  }
  people.hidden = false
}

function interact() {
  if (uiOpen() || !playing) return
  if (player.mode === "drive" && player.speed > 1.2) return
  const agent = nearestAgent()
  if (agent) {
    openTalk(agent.id)
    return
  }
  const place = nearestPlace()
  if (place && (place.cat === "food" || place.cat === "convenience" || place.cat === "shop")) {
    toast(buyAt(place, player))
    updateHud()
  }
}

function ride() {
  if (!playing || uiOpen()) return
  if (player.mode === "drive") {
    const v = vehicles.find((item) => item.id === player.vehicleId)
    player.mode = "foot"
    player.vehicleId = null
    player.speed = 0
    if (v) {
      // 臺灣左駕：左側車門方向為 (+cos(yaw), -sin(yaw))
      const lx = Math.cos(v.yaw)
      const lz = -Math.sin(v.yaw)
      const sideDist = v.halfW + 0.72
      const leftExit = moveWalkerPhysics(v.x, v.z, lx * sideDist, lz * sideDist, 0.34, vehicles, physics, sim.nav)
      player.x = leftExit.x
      player.z = leftExit.z
    }
    sound.updateEngine(false, false, 0, false)
    return
  }
  const v = nearestVehicle()
  if (!v) {
    toast("附近沒有車。")
    return
  }
  if (v.ownerId) {
    const owner = agentById(sim, v.ownerId)
    if (owner && dist(owner, player) < 18) {
      owner.relations.player = (owner.relations.player ?? 0) - 12
      pushMemory(owner, sim.minute, "player", `${player.name}騎走了我的車，我就在旁邊。`)
      sim.alert = Math.min(3, sim.alert + 0.45)
      sim.headlines.push(`${owner.name}看見你把車騎走。`)
      toast(`${owner.name}看見了，這件事會被記住。`)
    }
  }
  player.mode = "drive"
  player.vehicleId = v.id
  player.x = v.x
  player.z = v.z
  player.yaw = v.yaw
}

function movePlayer(dt: number, now: number) {
  const forward =
    (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) -
    (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0) +
    (joy.active ? -joy.y : 0)
  const strafe =
    (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) -
    (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0) +
    (joy.active ? joy.x : 0)

  const activeVeh = player.mode === "drive" ? vehicles.find((item) => item.id === player.vehicleId) ?? null : null
  if (player.mode === "drive" && !activeVeh) {
    player.mode = "foot"
    player.vehicleId = null
  }

  // 所有車輛永遠由剛體物理系統更新（即使下車或撞到停放車輛，也會真實滑行、旋轉、碰撞與停下）
  const vehEvents = stepVehicles(
    vehicles,
    activeVeh?.id ?? null,
    {
      throttle: activeVeh ? forward : 0,
      steer: activeVeh ? strafe : 0,
      brake: activeVeh ? keys.has("Space") : false,
    },
    physics,
    sim.nav,
    dt,
  )

  const pedEvents = resolveVehiclePedestrians(vehicles, sim.agents, physics, sim.nav, dt, (a, hitSpeed) => {
    if (now - (hitAt.get(a.id) ?? 0) < 1400) return
    hitAt.set(a.id, now)
    if (hitSpeed > 2.4) {
      bumpAgent(sim, a.id)
      toast(`${a.name}被車撞倒了！`)
    }
  })

  for (const ev of [...vehEvents, ...pedEvents]) {
    city.spawnImpact(ev)
    sound.crash(ev.intensity, ev.kind)
    const dPlayer = Math.hypot(ev.x - player.x, ev.z - player.z)
    if (dPlayer < 16) {
      camShake = Math.min(0.45, camShake + ev.intensity * 0.38 * (1 - dPlayer / 16))
    }
  }

  if (activeVeh) {
    playerVx = 0
    playerVz = 0
    player.x = activeVeh.x
    player.z = activeVeh.z
    player.yaw = activeVeh.yaw
    player.speed = Math.abs(activeVeh.speed)
    sound.updateEngine(true, activeVeh.kind === "car", activeVeh.speed, activeVeh.braking)
    return
  }

  sound.updateEngine(false, false, 0, false)
  const fx = Math.sin(cameraYaw)
  const fz = Math.cos(cameraYaw)
  // Three.js 右手座標系（+Y 朝上）：前向向量 F × Up = (-cos(yaw), 0, sin(yaw)) 才是畫面右方
  const rx = -Math.cos(cameraYaw)
  const rz = Math.sin(cameraYaw)
  let mx = fx * forward + rx * strafe
  let mz = fz * forward + rz * strafe
  const inputLen = Math.hypot(mx, mz)
  const maxSpeed = keys.has("ShiftLeft") || keys.has("ShiftRight") ? 9.6 : 5.8
  let targetVx = 0
  let targetVz = 0
  if (inputLen > 0.001) {
    const scale = Math.min(1, inputLen) / inputLen
    mx *= scale
    mz *= scale
    targetVx = mx * maxSpeed
    targetVz = mz * maxSpeed
  }

  // 連續平滑加減速與慣性過渡：不鎖死 4 向或 8 向，切換方向時沿順滑弧線無段轉向
  const blend = 1 - Math.exp(-dt * (inputLen > 0.001 ? 10.5 : 12.5))
  playerVx += (targetVx - playerVx) * blend
  playerVz += (targetVz - playerVz) * blend

  const speed = Math.hypot(playerVx, playerVz)
  if (speed > 0.06) {
    const next = moveWalkerPhysics(
      player.x,
      player.z,
      playerVx * dt,
      playerVz * dt,
      0.34,
      vehicles,
      physics,
      sim.nav,
      sim.agents,
    )
    const movedX = next.x - player.x
    const movedZ = next.z - player.z
    player.speed = Math.hypot(movedX, movedZ) / Math.max(dt, 0.001)
    player.x = next.x
    player.z = next.z
    // 實際貼牆滑行時同步衰減被擋方向的速度分量，避免離牆時突然暴衝
    if (dt > 0.0005 && player.speed < speed * 0.85) {
      playerVx = movedX / dt
      playerVz = movedZ / dt
    }
    const desiredYaw = Math.atan2(playerVx, playerVz)
    let yawDiff = desiredYaw - player.yaw
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2
    player.yaw += yawDiff * (1 - Math.exp(-dt * 14))
  } else {
    playerVx = 0
    playerVz = 0
    player.speed = 0
  }
}

function pullFollower(dt: number) {
  const zhou = agentById(sim, STORY.zhou)
  if (!zhou?.flags.following) return
  const d = dist(zhou, player)
  if (d < 2.4 || d > 40) return
  const step = Math.min(d - 1.8, Math.max(4, player.speed) * dt)
  const next = tryMove(sim.nav, zhou.x, zhou.z, ((player.x - zhou.x) / d) * step, ((player.z - zhou.z) / d) * step, 0.34)
  zhou.x = next.x
  zhou.z = next.z
  zhou.yaw = Math.atan2(player.x - zhou.x, player.z - zhou.z)
}

function police(dt: number) {
  if (sim.alert < 0.9) {
    bust = 0
    return
  }
  const close = sim.agents.some((a) => a.role === "警察" && a.goal?.kind === "pursue" && dist(a, player) < 2.2)
  bust = close ? bust + dt : Math.max(0, bust - dt)
  if (bust < 1.5) return
  const station = sim.places.find((p) => p.cat === "police")
  player.money = Math.max(0, player.money - 600)
  player.mode = "foot"
  player.vehicleId = null
  player.speed = 0
  if (station) {
    player.x = station.x
    player.z = station.z
  }
  sim.alert = 0
  sim.minute += 25
  bust = 0
  toast("被帶回西門町派出所，罰了 600 元。時間過了二十五分鐘。")
}

function updateCamera(dt: number) {
  const activeVeh = player.mode === "drive" ? vehicles.find((v) => v.id === player.vehicleId) ?? null : null
  const inCar = activeVeh?.kind === "car"
  // 僅在駕駛載具移動時自動回正鏡頭；步行時維持自由視角，讓斜向、側走與退後皆能順暢無段移動不搶視角
  if (!dragging && playing && activeVeh && Math.abs(activeVeh.speed) > 0.35) {
    let delta = player.yaw - cameraYaw
    while (delta > Math.PI) delta -= Math.PI * 2
    while (delta < -Math.PI) delta += Math.PI * 2
    cameraYaw += delta * (1 - Math.exp(-dt * 4.2))
  }
  const distWanted = inCar ? camDist + 3.0 : player.mode === "drive" ? camDist + 1.8 : camDist
  const fx = Math.sin(cameraYaw)
  const fz = Math.cos(cameraYaw)
  let used = distWanted
  let cx = player.x - fx * distWanted
  let cz = player.z - fz * distWanted
  for (let t = 1; t >= 0.35; t -= 0.1) {
    const px = player.x - fx * distWanted * t
    const pz = player.z - fz * distWanted * t
    if (!circleBlocked(sim.nav, px, pz, 0.25)) {
      cx = px
      cz = pz
      used = distWanted * t
      break
    }
  }
  const height = (inCar ? 2.55 : player.mode === "drive" ? 2.25 : 2.0) * (0.8 + 0.2 * (used / distWanted))
  const shakeX = camShake > 0.004 ? (Math.random() - 0.5) * camShake : 0
  const shakeY = camShake > 0.004 ? (Math.random() - 0.5) * camShake * 0.7 : 0
  camShake *= Math.exp(-9 * dt)

  const targetFov = player.mode === "drive" ? Math.min(58, 48 + player.speed * 0.48) : 48
  if (Math.abs(city.camera.fov - targetFov) > 0.05) {
    city.camera.fov += (targetFov - city.camera.fov) * Math.min(1, dt * 6)
    city.camera.updateProjectionMatrix()
  }

  city.camera.position.set(cx + shakeX, height + shakeY, cz)
  city.camera.lookAt(player.x + fx * (inCar ? 4.5 : 3.0), inCar ? 1.4 : 1.55, player.z + fz * (inCar ? 4.5 : 3.0))
}

let titlePhase = 0
function titleCamera(dt: number) {
  titlePhase += dt * 0.22
  const yaw = player.yaw + Math.sin(titlePhase) * 0.28
  const distWanted = 6.2
  const fx = Math.sin(yaw)
  const fz = Math.cos(yaw)
  let cx = map.spawn.x - fx * distWanted
  let cz = map.spawn.z - fz * distWanted
  for (let t = 1; t >= 0.45; t -= 0.1) {
    const px = map.spawn.x - fx * distWanted * t
    const pz = map.spawn.z - fz * distWanted * t
    if (!circleBlocked(sim.nav, px, pz, 0.35)) {
      cx = px
      cz = pz
      break
    }
  }
  city.camera.position.set(cx, 2.7, cz)
  city.camera.lookAt(map.spawn.x + fx * 6.0, 2.4, map.spawn.z + fz * 6.0)
}

let last = performance.now()
let heard = 0
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000)
  last = now
  if (playing && !paused && !uiOpen()) {
    movePlayer(dt, now)
    sim.player.x = player.x
    sim.player.z = player.z
    sim.player.name = player.name
    const gameMin = dt * (GAME_SEC_PER_REAL / 60) * timeScale
    stepMinutes(sim, gameMin)
    pullFollower(dt)
    police(dt)
    refreshObjectives(sim, missions)
    const paid = noteRideReward(missions, player)
    if (paid) toast(paid.text)
    sideTimer += dt
    if (sideTimer > 8) {
      sideTimer = 0
      const text = considerSideJob(sim, missions)
      if (text) toast(text)
    }
    saveTimer += dt
    if (saveTimer > 20) {
      saveTimer = 0
      writeSave()
    }
    updateHud()
    if (sim.headlines.length > heard) {
      const fresh = sim.headlines.slice(heard)
      heard = sim.headlines.length
      for (const line of fresh) {
        if (/出生|懷孕|上學|成年|退休|落成|開工|收了|住在一起|滿一歲|啟用/.test(line)) toast(line)
      }
    }
  } else {
    sound.mute()
  }
  if (playing) updateCamera(dt)
  else if (city) titleCamera(dt)
  if (city && physics) {
    city.update({ sim, player, vehicles, physics, minute: sim.minute, dt })
    city.draw()
  }
  if (playing) {
    updateLabels()
    const mini = document.querySelector<HTMLCanvasElement>("#mini")!
    drawMap(mini, false)
    if (!mapfull.hidden) {
      const big = document.querySelector<HTMLCanvasElement>("#mapc")!
      big.width = 900
      big.height = 700
      drawMap(big, true)
    }
  }
  requestAnimationFrame(frame)
}

function applyState(data: ReturnType<typeof snapshot>) {
  sim.minute = data.minute
  sim.alert = data.alert
  sim.headlines = data.headlines.slice()
  sim.arguments = data.arguments.slice()
  sim.mark = data.mark
  sim.agents = data.agents
  for (const a of sim.agents) normalizeAgent(a)
  if (data.places) sim.places = data.places
  if (data.civic) sim.civic = data.civic
  ensureCivic(sim)
  player = data.player
  playerVx = 0
  playerVz = 0
  vehicles = data.vehicles.map((v) => ensureVehiclePhysics(v))
  missions = data.missions
  cameraYaw = data.cameraYaw
  sim.player.x = player.x
  sim.player.z = player.z
  sim.player.name = player.name
  heard = sim.headlines.length
}

function begin(saved: ReturnType<typeof snapshot> | null) {
  sound.unlock()
  const nameInput = document.querySelector<HTMLInputElement>("#name")!
  const name = (nameInput.value || "阿凱").trim().slice(0, 8) || "阿凱"
  applyState(saved ?? (JSON.parse(freshJson) as ReturnType<typeof snapshot>))
  player.name = name
  sim.player.name = name
  playing = true
  paused = false
  title.hidden = true
  hud.hidden = false
  view.focus()
  toast("十七點四十分，西門町。先去找林曉恩。")
}

function bind() {
  window.addEventListener("keydown", (event) => {
    if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) event.preventDefault()
    keys.add(event.code)
    if (!playing) return
    if (event.code === "KeyE") interact()
    if (event.code === "KeyF") ride()
    if (event.code === "KeyJ") journal.hidden ? openJournal() : (journal.hidden = true)
    if (event.code === "KeyM") mapfull.hidden = !mapfull.hidden
    if (event.code === "KeyT") people.hidden ? openPeople() : (people.hidden = true)
    if (event.code === "KeyH" && player.mode === "drive") {
      const v = vehicles.find((item) => item.id === player.vehicleId)
      sound.horn(v?.kind === "car")
      hornNear(sim, player.x, player.z)
    }
    if (event.code === "BracketRight") timeScale = timeScale === 1 ? 5 : timeScale === 5 ? 20 : timeScale === 20 ? 80 : 1
    if (event.code === "BracketLeft") timeScale = timeScale === 80 ? 20 : timeScale === 20 ? 5 : timeScale === 5 ? 1 : 80
    if (event.code === "Escape") {
      if (!talk.hidden) talk.hidden = true
      else if (!journal.hidden) journal.hidden = true
      else if (!people.hidden) people.hidden = true
      else if (!mapfull.hidden) mapfull.hidden = true
      else pause.hidden = !pause.hidden
    }
  })
  window.addEventListener("keyup", (event) => keys.delete(event.code))
  window.addEventListener("blur", () => {
    keys.clear()
    playerVx = 0
    playerVz = 0
  })
  view.addEventListener("pointerdown", (event) => {
    dragging = true
    lastX = event.clientX
    view.focus()
  })
  window.addEventListener("pointermove", (event) => {
    if (!dragging) return
    cameraYaw -= (event.clientX - lastX) * 0.005
    lastX = event.clientX
  })
  window.addEventListener("pointerup", () => {
    dragging = false
  })
  view.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault()
      camDist = Math.max(3.2, Math.min(12, camDist + event.deltaY * 0.01))
    },
    { passive: false },
  )
  view.addEventListener("contextmenu", (event) => event.preventDefault())
  $("start").addEventListener("click", () => begin(null))
  $("resume").addEventListener("click", () => begin(readSave()))
  $("resume-play").addEventListener("click", () => {
    pause.hidden = true
  })
  $("to-title").addEventListener("click", () => {
    writeSave()
    playing = false
    pause.hidden = true
    hud.hidden = true
    title.hidden = false
    $("resume").hidden = false
  })
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-close]")) {
    button.addEventListener("click", () => {
      const id = button.dataset.close
      if (id) $(id).hidden = true
    })
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-act]")) {
    button.addEventListener("click", () => {
      const act = button.dataset.act
      if (act === "use") interact()
      if (act === "ride") ride()
      if (act === "journal") openJournal()
      if (act === "map") mapfull.hidden = false
    })
  }
  const stick = $("stick")
  const nub = stick.querySelector("span")!
  stick.addEventListener("pointerdown", (event) => {
    stick.setPointerCapture(event.pointerId)
    joy.active = true
  })
  stick.addEventListener("pointermove", (event) => {
    if (!joy.active) return
    const rect = stick.getBoundingClientRect()
    const x = (event.clientX - rect.left - rect.width / 2) / (rect.width / 2)
    const y = (event.clientY - rect.top - rect.height / 2) / (rect.height / 2)
    joy.x = Math.max(-1, Math.min(1, x))
    joy.y = Math.max(-1, Math.min(1, y))
    nub.style.left = `${35 + joy.x * 28}px`
    nub.style.top = `${35 + joy.y * 28}px`
  })
  const endStick = () => {
    joy.active = false
    joy.x = 0
    joy.y = 0
    nub.style.left = "35px"
    nub.style.top = "35px"
  }
  stick.addEventListener("pointerup", endStick)
  stick.addEventListener("pointercancel", endStick)
  window.addEventListener("resize", () => city?.resize())
}

function parkNearSpawn(list: Vehicle[], spawn: { x: number; z: number; yaw: number }) {
  const spots = [
    [2.6, 0.4],
    [-2.6, 0.6],
    [0.8, 3.0],
  ]
  const colors = [0xc94238, 0xe8eaed, 0x2a313b]
  spots.forEach(([dx, dz], index) => {
    const spot = nearestFree(sim.nav, spawn.x + dx, spawn.z + dz, 5)
    if (!spot) return
    if (list.some((item) => dist(item, spot) < 2.4)) return
    list.push(
      initVehiclePhysics({
        id: `sco-start-${index}`,
        kind: "scooter",
        x: spot.x,
        z: spot.z,
        yaw: 0.4 + index * 0.25,
        speed: 0,
        color: colors[index] ?? 0xc94238,
      }),
    )
  })
}

function streetSpawn(): { x: number; z: number; yaw: number } {
  const road = map.roads.find((item) => item.name === "漢中街") ?? map.roads.find((item) => item.name === "成都路")
  if (!road) return { x: map.spawn.x, z: map.spawn.z, yaw: 0 }
  const idx = Math.floor(road.pts.length / 2)
  const mid = road.pts[idx]
  const next = road.pts[Math.min(road.pts.length - 1, idx + 1)]
  const prev = road.pts[Math.max(0, idx - 1)]
  const yaw = Math.atan2(next[0] - prev[0], next[1] - prev[1])
  const pos = nearestFree(sim.nav, mid[0], mid[1], 8) ?? { x: mid[0], z: mid[1] }
  return { x: pos.x, z: pos.z, yaw }
}

async function boot() {
  bind()
  showLoading("正在讀西門町的路網…", 0.05)
  const response = await fetch("/map.json")
  map = (await response.json()) as GameMap
  const nav = decodeNav(map.nav)
  showLoading("把店家和住家對上路口…", 0.12)
  const loaded = loadPlaces(map, nav)
  const agents = buildPopulation(loaded.places, loaded.homes)
  sim = {
    minute: CATCHUP_FROM,
    agents,
    places: loaded.places,
    nav,
    alert: 0,
    raining: false,
    headlines: ["早上八點，西門町剛醒。"],
    arguments: [],
    player: { x: map.spawn.x, z: map.spawn.z, name: "阿凱" },
    mark: -1,
  }
  ensureCivic(sim)
  await runCatchUp(sim, CATCHUP_FROM, START_MINUTE, (ratio) => {
    showLoading("路人正在過今天，沒有人走固定路線…", 0.15 + ratio * 0.7)
  })
  vehicles = scatterVehicles(map, nav)
  for (const v of vehicles) {
    if (v.kind !== "scooter") continue
    let owner: (typeof agents)[number] | null = null
    let best = 18
    for (const a of sim.agents) {
      if (!a.hasScooter) continue
      const d = dist(a, v)
      if (d < best) {
        best = d
        owner = a
      }
    }
    if (owner) v.ownerId = owner.id
  }
  const spawn = streetSpawn()
  parkNearSpawn(vehicles, spawn)
  map.spawn = { ...map.spawn, x: spawn.x, z: spawn.z }
  sim.player.x = spawn.x
  sim.player.z = spawn.z
  cameraYaw = spawn.yaw
  player = {
    name: "阿凱",
    x: spawn.x,
    z: spawn.z,
    yaw: spawn.yaw,
    money: 480,
    carrying: null,
    mode: "foot",
    vehicleId: null,
    speed: 0,
  }
  missions = initialMissions()
  refreshObjectives(sim, missions)
  freshJson = JSON.stringify(snapshot())
  showLoading("正在載入 3D 擬真街景與人物模型…", 0.85)
  await document.fonts.ready
  city = await createCity(view, map, sim.agents, vehicles, (ratio) => {
    showLoading("正在載入 3D 擬真街景與人物模型…", 0.85 + ratio * 0.14)
  })
  physics = buildPhysicsWorld(map, city.staticCircles, city.knockProps)
  city.resize()
  loading.hidden = true
  title.hidden = false
  if (readSave()) $("resume").hidden = false
  requestAnimationFrame(frame)
}

void boot()
