import {
  careOption,
  commuteVia,
  deliverDue,
  ensureCivic,
  decideYoung,
  noteShift,
  noteSocial,
  noteSpend,
  noteTraffic,
  refreshAges,
  rollDay,
  type Civic,
} from "./life"
import { findPath, tryMove, type NavGrid } from "./nav"
import {
  type Agent,
  type Goal,
  type GoalKind,
  type Memory,
  type Place,
  clamp,
  dayOf,
  dist,
  hash,
  hourOf,
  inShift,
  isOpen,
  isRush,
  isWeekend,
  livedYears,
  minuteOf,
} from "./types"

/**
 * 每個 NPC 是獨立代理人：需求會累積，做完一件事就重新評分，
 * 沒有每日固定路線。記憶、錢、下雨、玩家都會改寫下一個決定。
 */

export interface Sim {
  minute: number
  agents: Agent[]
  places: Place[]
  nav: NavGrid
  alert: number
  raining: boolean
  headlines: string[]
  arguments: { a: string; b: string; t: number }[]
  player: { x: number; z: number; name: string }
  mark: number
  civic?: Civic
  traffic?: number
}

export function placeById(sim: Sim, id: string | null | undefined): Place | undefined {
  if (!id) return undefined
  return sim.places.find((p) => p.id === id)
}

export function agentById(sim: Sim, id: string): Agent | undefined {
  return sim.agents.find((a) => a.id === id)
}

export function pushMemory(a: Agent, minute: number, kind: string, text: string, extra?: Partial<Memory>) {
  a.memory.push({ t: minute, day: dayOf(minute), kind, text, ...extra })
  if (a.memory.length > 28) a.memory.splice(0, a.memory.length - 28)
}

function headline(sim: Sim, text: string) {
  sim.headlines.push(text)
  if (sim.headlines.length > 14) sim.headlines.splice(0, sim.headlines.length - 14)
}

function homeOf(sim: Sim, a: Agent): Place | undefined {
  return placeById(sim, a.homeId)
}

function ateRecently(a: Agent, placeId: string, minute: number, within: number): boolean {
  for (let i = a.memory.length - 1; i >= 0; i--) {
    const m = a.memory[i]
    if (minute - m.t > within) break
    if (m.kind === "ate" && m.placeId === placeId) return true
  }
  return false
}

function nearest(places: Place[], x: number, z: number, n: number, pred: (p: Place) => boolean): Place[] {
  const scored: { p: Place; d: number }[] = []
  for (const p of places) {
    if (!pred(p)) continue
    scored.push({ p, d: (p.x - x) ** 2 + (p.z - z) ** 2 })
  }
  scored.sort((a, b) => a.d - b.d)
  return scored.slice(0, n).map((s) => s.p)
}

function occupancy(sim: Sim, placeId: string): number {
  let n = 0
  for (const a of sim.agents) {
    if (a.goal?.placeId === placeId && (a.goal.kind === "eat" || a.goal.kind === "work" || a.goal.kind === "fun")) n++
  }
  return n
}

function blankGoal(
  kind: GoalKind,
  label: string,
  x: number,
  z: number,
  doLeft: number,
  placeId?: string,
  otherId?: string,
): Goal {
  return {
    kind,
    label,
    placeId,
    otherId,
    x,
    z,
    stage: kind === "wait" ? "do" : "go",
    doLeft,
    path: [],
    pathI: 0,
    anchorX: x,
    anchorZ: z,
    stuck: 0,
  }
}

export function decide(a: Agent, sim: Sim): Goal {
  const young = decideYoung(a, sim)
  if (young) return young
  const minute = sim.minute
  const hour = hourOf(minute)
  const day = dayOf(minute)
  const home = homeOf(sim, a)
  const hx = home?.x ?? a.x
  const hz = home?.z ?? a.z
  const noise = (key: string) => (hash(`${a.id}:${day}:${key}`) - 0.5) * 0.2
  let best = -1e9
  let pick = blankGoal("wander", "在西門町晃晃", a.x, a.z, 10)

  const consider = (score: number, goal: Goal) => {
    if (score > best) {
      best = score
      pick = goal
    }
  }

  if (a.flags.following) {
    consider(
      6,
      blankGoal("follow", `跟著${sim.player.name}`, sim.player.x, sim.player.z, 1),
    )
  }

  if (a.flags.hurtUntil > minute) {
    consider(3.2, blankGoal("flee", "先離開這裡", hx, hz, 20, a.homeId))
  }

  if (a.role === "警察" && sim.alert > 0.45) {
    const duty = inShift(hour, a.shift) ? 1.3 : 0.35
    consider(duty + sim.alert * 1.4, blankGoal("pursue", "過去看看那個亂騎車的人", sim.player.x, sim.player.z, 1))
  }

  if (a.flags.waitingMission) {
    consider(2.45 - a.needs.hunger * 1.35 - a.needs.fatigue * 0.35, blankGoal("wait", "先等一下", a.x, a.z, 6))
  }

  let sleep = a.needs.fatigue * 2.15
  if (hour >= 23 || hour < 6) sleep += 0.72 * (1.15 - a.traits.night)
  if (hour >= 1 && hour < 5 && a.traits.night > 0.62) sleep -= 0.5
  if (a.needs.fatigue < 0.28 && hour > 8 && hour < 22) sleep -= 0.85
  consider(sleep + noise("sleep"), blankGoal("sleep", "回家睡覺", hx, hz, 100, a.homeId))

  consider(
    a.needs.hunger * 1.15 + (a.money < 70 ? 0.5 : 0) + noise("eat-home"),
    blankGoal("eat", "回家弄點吃的", hx, hz, 24, a.homeId),
  )

  const foods = nearest(sim.places, a.x, a.z, 6, (p) => p.cat === "food" && isOpen(p, minute))
  if (a.favoritePlaceId) {
    const fav = placeById(sim, a.favoritePlaceId)
    if (fav && isOpen(fav, minute) && !foods.some((p) => p.id === fav.id)) foods.push(fav)
  }
  for (const p of foods) {
    const d = Math.hypot(p.x - a.x, p.z - a.z)
    let s = a.needs.hunger * 2.05 - d * 0.0035 - occupancy(sim, p.id) * 0.16
    if (a.money < p.price) s -= 2.4
    if (ateRecently(a, p.id, minute, 160)) s -= 1.75
    if (a.favoritePlaceId === p.id) s += 0.42 + a.traits.foodie * 0.28
    if (sim.raining && d > 50) s -= 0.28
    consider(s + noise("eat" + p.id), blankGoal("eat", `去${p.name}吃東西`, p.x, p.z, 26, p.id))
  }

  if (a.role === "外送員" && (inShift(hour, a.shift) || (hour >= 11 && hour < 20))) {
    const drop = nearest(sim.places, a.x, a.z, 4, (p) => p.cat === "food" && isOpen(p, minute) && !p.shut)
    const pick = drop[Math.floor(hash(`${a.id}:${day}:${Math.floor(minute / 25)}:dl`) * drop.length)]
    if (pick) {
      consider(1.32 - a.needs.hunger * 0.35, blankGoal("deliver", `送一單到${pick.name}一帶`, pick.x, pick.z, 16, pick.id))
    }
  }

  if (a.jobPlaceId && a.shift) {
    const job = placeById(sim, a.jobPlaceId)
    if (job && !job.shut) {
      const worked = a.memory.filter((m) => m.kind === "work" && m.day === day).length
      let s = (inShift(hour, a.shift) ? 1.18 : -0.4) - a.needs.hunger * 0.42 - a.needs.fatigue * 0.9
      if (a.money < 220) s += 0.32
      if (a.money > 2200) s -= 0.18
      s -= Math.min(0.4, worked * 0.04)
      if (job.cat === "site" && !isOpen(job, minute)) s -= 2.2
      if (isWeekend(minute) && job.cat !== "food" && job.cat !== "convenience" && job.cat !== "police" && a.role !== "警察" && job.cat !== "site") {
        s -= 0.9
      }
      if (sim.raining) s += 0.08
      const shift = blankGoal("work", job.cat === "site" ? `到${job.name}施工` : `在${job.name}上班`, job.x, job.z, 40, job.id)
      const via = commuteVia(sim, a, job)
      if (via) {
        shift.viaX = via.x
        shift.viaZ = via.z
        shift.label = `先去轉車，再去${job.name}`
      }
      consider(s + noise("work"), shift)
    }
  }

  const care = careOption(a, sim)
  if (care) consider(care.score, care.goal)

  const toilet = nearest(sim.places, a.x, a.z, 1, (p) => p.cat === "convenience" || p.cat === "home")[0]
  const tx = toilet?.x ?? hx
  const tz = toilet?.z ?? hz
  consider(a.needs.bladder * 2.5 - 0.35, blankGoal("toilet", "去一下洗手間", tx, tz, 6, toilet?.id ?? a.homeId))

  if (hour >= 17 || hour < 2 || a.traits.night > 0.55) {
    const funs = nearest(
      sim.places,
      a.x,
      a.z,
      3,
      (p) => (p.cat === "cinema" || p.cat === "karaoke" || p.cat === "fun") && isOpen(p, minute),
    )
    for (const p of funs) {
      const d = Math.hypot(p.x - a.x, p.z - a.z)
      const did = a.memory.some((m) => m.kind === "fun" && m.placeId === p.id && m.day === day)
      let s = a.needs.fun * 1.45 - d * 0.003 - (did ? 1.1 : 0)
      if (a.money < p.price) s -= 2
      if (sim.raining && p.cat !== "cinema" && p.cat !== "karaoke") s -= 0.3
      consider(s + noise("fun" + p.id), blankGoal("fun", `去${p.name}`, p.x, p.z, p.cat === "cinema" ? 80 : 36, p.id))
    }
  }

  const shopped = a.memory.some((m) => m.kind === "shop" && m.day === day)
  if (!shopped) {
    const shop = nearest(sim.places, a.x, a.z, 1, (p) => (p.cat === "convenience" || p.cat === "shop") && isOpen(p, minute))[0]
    if (shop) {
      const d = Math.hypot(shop.x - a.x, shop.z - a.z)
      const s = 0.18 + a.needs.fun * 0.25 - d * 0.002 + (a.money < shop.price ? -1.5 : 0)
      consider(s + noise("shop"), blankGoal("shop", `去${shop.name}看看`, shop.x, shop.z, 14, shop.id))
    }
  }

  for (const o of sim.agents) {
    if (o.id === a.id) continue
    const d = dist(a, o)
    if (d > 16) continue
    if (a.flags.argued.includes(o.id)) continue
    const rel = a.relations[o.id] ?? 0
    let s = a.needs.social * 1.25 + a.traits.social * 0.35 + rel * 0.02 - d * 0.03 - a.needs.hunger * 0.55
    if (inShift(hour, a.shift)) s -= 0.45
    consider(s + noise("soc" + o.id), blankGoal("social", `跟${o.name}說說話`, o.x, o.z, 10, undefined, o.id))
  }

  const plaza = nearest(sim.places, a.x, a.z, 4, (p) => p.cat === "landmark" || p.cat === "worship")
  const spot = plaza[Math.floor(hash(`${a.id}:${day}:${Math.floor(minute / 30)}:w`) * plaza.length)] ?? plaza[0]
  if (spot) {
    consider(
      0.22 + a.needs.fun * 0.35 + noise("wander"),
      blankGoal("wander", `走到${spot.name}看看`, spot.x, spot.z, 12, spot.id),
    )
  }

  return pick
}

function canPause(a: Agent): boolean {
  if (a.flags.waitingMission || a.flags.following) return false
  if (a.role === "警察" && a.goal?.kind === "pursue") return false
  if (!a.goal) return true
  return a.goal.kind === "wander" || a.goal.kind === "shop" || a.goal.kind === "fun"
}

function finishGoal(sim: Sim, a: Agent) {
  const goal = a.goal
  if (!goal) return
  const place = placeById(sim, goal.placeId)
  if (goal.kind === "eat") {
    if (place && place.cat !== "home" && place.price > 0 && a.money >= place.price) {
      a.money -= place.price
      noteSpend(place, place.price)
      a.needs.hunger = 0.14
      pushMemory(a, sim.minute, "ate", `在${place.name}吃了東西，花了${place.price}元。`, { placeId: place.id })
      if (a.story) headline(sim, `${a.name}在${place.name}吃了東西。`)
    } else {
      a.needs.hunger = Math.max(0.2, a.needs.hunger - 0.45)
      pushMemory(a, sim.minute, "ate", "回家隨便吃了一點。", { placeId: a.homeId })
    }
  } else if (goal.kind === "sleep") {
    a.needs.fatigue = Math.max(0.08, a.needs.fatigue - 0.55)
    pushMemory(a, sim.minute, "sleep", "睡了一覺。")
  } else if (goal.kind === "work" && place) {
    const pay = place.cat === "site" ? 110 : 85
    a.money += pay
    a.needs.fatigue = clamp(a.needs.fatigue + 0.06)
    noteShift(sim, a, place)
    pushMemory(a, sim.minute, "work", `在${place.name}上了一陣班，進帳${pay}元。`, { placeId: place.id })
  } else if (goal.kind === "deliver" && place) {
    const pay = 70
    a.money += pay
    noteSpend(place, 35)
    a.needs.fatigue = clamp(a.needs.fatigue + 0.04)
    pushMemory(a, sim.minute, "deliver", `送了一單到${place.name}一帶，進帳${pay}元。`, { placeId: place.id })
  } else if (goal.kind === "study" && place) {
    a.needs.fun = clamp(a.needs.fun - 0.12)
    a.needs.fatigue = clamp(a.needs.fatigue + 0.05)
    pushMemory(a, sim.minute, "study", `在${place.name}上了一陣課。`, { placeId: place.id })
  } else if (goal.kind === "care") {
    const child = goal.otherId ? agentById(sim, goal.otherId) : undefined
    if (child) {
      child.needs.hunger = Math.min(child.needs.hunger, 0.22)
      child.needs.social = clamp(child.needs.social - 0.3)
      pushMemory(a, sim.minute, "care", `顧了${child.name}一下。`, { otherId: child.id })
      pushMemory(child, sim.minute, "care", `${a.name}來陪我。`, { otherId: a.id })
    }
    a.needs.fatigue = clamp(a.needs.fatigue + 0.04)
  } else if (goal.kind === "accompany") {
    a.needs.social = clamp(a.needs.social - 0.15)
  } else if (goal.kind === "shop" && place) {
    const cost = Math.min(a.money, Math.max(30, Math.round(place.price * 0.25)))
    a.money -= cost
    noteSpend(place, cost)
    a.needs.fun = clamp(a.needs.fun - 0.22)
    pushMemory(a, sim.minute, "shop", `在${place.name}逛了一下，花了${cost}元。`, { placeId: place.id })
  } else if (goal.kind === "fun" && place) {
    if (a.money >= place.price) {
      a.money -= place.price
      noteSpend(place, place.price)
      a.needs.fun = 0.12
      pushMemory(a, sim.minute, "fun", `在${place.name}待了一陣子。`, { placeId: place.id })
      if (a.story) headline(sim, `${a.name}去了${place.name}。`)
    } else {
      pushMemory(a, sim.minute, "fun", `走到${place.name}，發現錢不夠就離開了。`, { placeId: place.id })
    }
  } else if (goal.kind === "toilet") {
    a.needs.bladder = 0.05
  } else if (goal.kind === "social") {
    a.needs.social = clamp(a.needs.social - 0.38)
    const other = goal.otherId ? agentById(sim, goal.otherId) : undefined
    if (other) {
      a.relations[other.id] = (a.relations[other.id] ?? 0) + 6
      noteSocial(sim, a, other)
      pushMemory(a, sim.minute, "social", `跟${other.name}聊了一會兒。`, { otherId: other.id })
    }
  } else if (goal.kind === "wander" && place) {
    a.needs.fun = clamp(a.needs.fun - 0.08)
    pushMemory(a, sim.minute, "wander", `在${place.name}附近晃了一圈。`, { placeId: place.id })
  } else if (goal.kind === "wait") {
    pushMemory(a, sim.minute, "wait", "在原地等了一下。")
  } else if (goal.kind === "flee") {
    a.needs.fatigue = clamp(a.needs.fatigue - 0.04)
    pushMemory(a, sim.minute, "flee", "先躲回比較熟的地方。")
  }
  a.goal = null
  a.riding = false
}

function ensurePath(sim: Sim, a: Agent) {
  const goal = a.goal
  if (!goal || goal.stage !== "go" || goal.path.length > 0) return
  let tx = goal.x
  let tz = goal.z
  if (goal.viaX !== undefined && goal.viaZ !== undefined) {
    if (Math.hypot(a.x - goal.viaX, a.z - goal.viaZ) < 4.5) {
      goal.viaX = undefined
      goal.viaZ = undefined
    } else {
      tx = goal.viaX
      tz = goal.viaZ
    }
  }
  if (Math.hypot(a.x - tx, a.z - tz) < 3.4 && tx === goal.x && tz === goal.z) {
    goal.stage = "do"
    return
  }
  const path = findPath(sim.nav, a.x, a.z, tx, tz)
  if (!path) {
    pushMemory(a, sim.minute, "blocked", `想去「${goal.label}」，但這條路走不通。`)
    a.goal = null
    a.riding = false
    return
  }
  goal.path = path
  // findPath 的 path[0] 是起點格中心，可能落在角色身後；若已靠近則直接從 path[1] 往前走，避免原地折返
  goal.pathI = path.length > 1 && Math.hypot(path[0].x - a.x, path[0].z - a.z) < sim.nav.cell * 1.15 ? 1 : 0
}

function moveAgent(sim: Sim, a: Agent, dt: number) {
  const goal = a.goal
  if (!goal || goal.stage !== "go") {
    a.riding = false
    return
  }
  const remain = dist(a, goal)
  const grown = livedYears(a.bornMinute, a.age, sim.minute) >= 18
  a.riding =
    grown &&
    goal.kind !== "follow" &&
    goal.kind !== "accompany" &&
    goal.kind !== "care" &&
    a.hasScooter &&
    !sim.raining &&
    remain > 75
  const congestion = (sim.traffic ?? 0) > 10 ? 0.62 : (sim.traffic ?? 0) > 6 ? 0.8 : 1
  const rush = isRush(sim.minute) ? 0.78 : 1
  const mpm =
    goal.kind === "follow" || goal.kind === "accompany" ? (grown ? 78 : 16) : a.riding ? 72 * congestion * rush : (grown ? 22 : 14) * rush
  const expected = mpm * dt
  let budget = expected
  const beforeX = a.x
  const beforeZ = a.z
  let blocked = false
  while (budget > 0.0001 && goal.pathI < goal.path.length) {
    const p = goal.path[goal.pathI]
    const dx = p.x - a.x
    const dz = p.z - a.z
    const d = Math.hypot(dx, dz)
    if (d < 1.05) {
      goal.pathI++
      continue
    }
    const step = Math.min(budget, d)
    const next = tryMove(sim.nav, a.x, a.z, (dx / d) * step, (dz / d) * step, 0.3)
    const stepMoved = Math.hypot(next.x - a.x, next.z - a.z)
    if (stepMoved < step * 0.2) {
      blocked = true
      break
    }
    a.yaw = Math.atan2(next.x - a.x, next.z - a.z)
    a.x = next.x
    a.z = next.z
    budget -= step
  }
  if (goal.pathI >= goal.path.length && goal.path.length > 0) {
    if (goal.viaX !== undefined && goal.viaZ !== undefined && Math.hypot(a.x - goal.viaX, a.z - goal.viaZ) < 5.5) {
      goal.viaX = undefined
      goal.viaZ = undefined
      goal.path = []
      goal.pathI = 0
    } else {
      // 已抵達尋路終點（店家門口最近可行格），直接進入執行階段，避免在門前重複重算路徑來回抖動
      goal.stage = "do"
      goal.stuck = 0
    }
    return
  }
  const moved = Math.hypot(a.x - beforeX, a.z - beforeZ)
  if ((blocked || (expected > 0.001 && moved < expected * 0.25)) && remain > 4) {
    goal.stuck += dt
  } else {
    goal.stuck = Math.max(0, goal.stuck - dt * 2)
  }
  if (goal.stuck >= 0.45) {
    goal.path = []
    goal.pathI = 0
    goal.stuck = 0
    // 若在狹角卡住，嘗試推回最近可行格，若仍無解則重新決策
    const free = findPath(sim.nav, a.x, a.z, goal.x, goal.z)
    if (!free || free.length <= 1) {
      a.goal = null
      a.riding = false
    }
  }
}

function trackMovingTarget(sim: Sim, a: Agent) {
  const goal = a.goal
  if (!goal) return
  if (goal.kind !== "follow" && goal.kind !== "pursue" && goal.kind !== "social" && goal.kind !== "accompany" && goal.kind !== "care") return
  let tx = goal.x
  let tz = goal.z
  if (goal.kind === "follow" || goal.kind === "pursue") {
    tx = sim.player.x
    tz = sim.player.z
  } else if (goal.otherId) {
    const o = agentById(sim, goal.otherId)
    if (o) {
      tx = o.x
      tz = o.z
    }
  }
  const targetMoved = Math.hypot(tx - goal.anchorX, tz - goal.anchorZ)
  if (targetMoved > 7 || goal.path.length === 0) {
    goal.x = tx
    goal.z = tz
    goal.anchorX = tx
    goal.anchorZ = tz
    goal.path = []
    goal.pathI = 0
    if (dist(a, goal) > 2.6) goal.stage = "go"
  }
  if (dist(a, { x: tx, z: tz }) < 2.3) goal.stage = "do"
}

function maybeInterrupt(sim: Sim, a: Agent) {
  const goal = a.goal
  if (!goal) return
  if (goal.kind === "follow" || goal.kind === "pursue" || goal.kind === "flee" || goal.kind === "wait") return
  if (a.needs.hunger > 0.94 && goal.kind !== "eat") a.goal = null
  else if (a.needs.bladder > 0.96 && goal.kind !== "toilet") a.goal = null
  else if (a.needs.fatigue > 0.97 && goal.kind !== "sleep" && (hourOf(sim.minute) >= 23 || hourOf(sim.minute) < 6)) a.goal = null
}

function noteSkippedWork(sim: Sim, a: Agent, goal: Goal) {
  if (!a.jobPlaceId || !inShift(hourOf(sim.minute), a.shift)) return
  if (goal.kind === "work" || goal.kind === "wait" || goal.kind === "follow" || goal.kind === "deliver" || goal.kind === "care" || goal.kind === "study") return
  const recent = a.memory.some((m) => m.kind === "skip" && sim.minute - m.t < 50)
  if (recent) return
  const job = placeById(sim, a.jobPlaceId)
  pushMemory(a, sim.minute, "skip", `班表上應該在${job?.name ?? "店裡"}，但我先去做別的事。`, {
    placeId: a.jobPlaceId,
  })
  if (a.story) headline(sim, `${a.name}放下班表，${goal.label}。`)
}

function separate(sim: Sim) {
  const list = sim.agents
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i]
      const b = list[j]
      const d = dist(a, b)
      if (d <= 0.05 || d > 0.7) continue
      const push = (0.7 - d) * 0.35
      const nx = ((a.x - b.x) / d) * push
      const nz = ((a.z - b.z) / d) * push
      const pa = tryMove(sim.nav, a.x, a.z, nx, nz, 0.3)
      const pb = tryMove(sim.nav, b.x, b.z, -nx, -nz, 0.3)
      a.x = pa.x
      a.z = pa.z
      b.x = pb.x
      b.z = pb.z
    }
  }
}

function socialize(sim: Sim) {
  const list = sim.agents
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i]
      const b = list[j]
      if (dist(a, b) > 2.25) continue
      if (
        a.traits.patience < 0.34 &&
        b.traits.patience < 0.34 &&
        !a.flags.argued.includes(b.id) &&
        hash(`${a.id}:${b.id}:arg:${Math.floor(sim.minute / 12)}`) > 0.8
      ) {
        a.flags.argued.push(b.id)
        b.flags.argued.push(a.id)
        a.relations[b.id] = (a.relations[b.id] ?? 0) - 14
        b.relations[a.id] = (b.relations[a.id] ?? 0) - 14
        pushMemory(a, sim.minute, "argue", `跟${b.name}起了口角。`, { otherId: b.id })
        pushMemory(b, sim.minute, "argue", `跟${a.name}起了口角。`, { otherId: a.id })
        headline(sim, `${a.name}和${b.name}在路上吵了起來。`)
        sim.arguments.push({ a: a.id, b: b.id, t: sim.minute })
        if (sim.arguments.length > 8) sim.arguments.shift()
        if (canPause(a)) a.goal = null
        if (canPause(b)) b.goal = null
        continue
      }
      if (a.needs.social < 0.64 || b.needs.social < 0.64) continue
      if (!canPause(a) || !canPause(b)) continue
      if (a.goal?.kind === "social" && a.goal.otherId === b.id) continue
      if (hash(`${a.id}:${b.id}:soc:${Math.floor(sim.minute / 8)}`) < 0.62) continue
      a.goal = blankGoal("social", `跟${b.name}說說話`, b.x, b.z, 9, undefined, b.id)
      b.goal = blankGoal("social", `跟${a.name}說說話`, a.x, a.z, 9, undefined, a.id)
      a.goal.stage = "do"
      b.goal.stage = "do"
    }
  }
}

export function stepMinutes(sim: Sim, dt: number) {
  if (dt <= 0) return
  ensureCivic(sim)
  sim.traffic = sim.agents.filter((a) => a.riding).length
  noteTraffic(sim)
  const wasRain = sim.raining
  sim.raining = rainAt(sim.minute)
  if (sim.raining && !wasRain) headline(sim, "西門町開始下雨，騎樓底下的人變多了。")
  if (!sim.raining && wasRain) headline(sim, "雨停了。")

  const prevDay = dayOf(sim.minute)
  for (const a of sim.agents) {
    const sleeping = a.goal?.stage === "do" && a.goal.kind === "sleep"
    if (sleeping) {
      a.needs.fatigue = clamp(a.needs.fatigue - 0.01 * dt)
      a.needs.hunger = clamp(a.needs.hunger + 0.0011 * dt)
      a.needs.bladder = clamp(a.needs.bladder + 0.0008 * dt)
    } else {
      a.needs.hunger = clamp(a.needs.hunger + 0.0034 * dt)
      a.needs.fatigue = clamp(a.needs.fatigue + 0.0021 * dt)
      a.needs.social = clamp(a.needs.social + 0.0015 * dt)
      a.needs.fun = clamp(a.needs.fun + 0.0017 * dt)
      a.needs.bladder = clamp(a.needs.bladder + 0.0028 * dt)
    }

    maybeInterrupt(sim, a)
    if (!a.goal) {
      const goal = decide(a, sim)
      if (a.flags.waitingMission && goal.kind !== "wait" && goal.kind !== "follow") {
        a.flags.abandoned = a.flags.waitingMission
        headline(sim, `${a.name}沒有再等，決定${goal.label}。`)
        a.flags.waitingMission = null
      }
      noteSkippedWork(sim, a, goal)
      a.goal = goal
    }
    trackMovingTarget(sim, a)
    if (a.goal && a.goal.stage === "go") {
      const place = placeById(sim, a.goal.placeId)
      if (place && place.cat !== "home" && (a.goal.kind === "eat" || a.goal.kind === "shop" || a.goal.kind === "fun") && !isOpen(place, sim.minute)) {
        pushMemory(a, sim.minute, "closed", `${place.name}沒開，白走一趟。`, { placeId: place.id })
        a.goal = null
        a.riding = false
        continue
      }
    }
    ensurePath(sim, a)
    moveAgent(sim, a, dt)
    if (a.goal?.stage === "do" && a.goal.kind !== "follow" && a.goal.kind !== "pursue") {
      a.goal.doLeft -= dt
      a.riding = false
      if (a.goal.doLeft <= 0) finishGoal(sim, a)
    }
  }
  separate(sim)
  const bucket = Math.floor(sim.minute * 4)
  if (bucket !== sim.mark) {
    sim.mark = bucket
    socialize(sim)
  }
  sim.minute += dt
  if (dayOf(sim.minute) !== prevDay) {
    for (const a of sim.agents) a.flags.argued = []
    rollDay(sim)
  }
  deliverDue(sim)
  refreshAges(sim)
  sim.alert = Math.max(0, sim.alert - 0.012 * dt)
}

export function rainAt(minute: number): boolean {
  const day = dayOf(minute)
  if (hash(`rainday:${day}`) < 0.42) return false
  const start = 18 * 60 + Math.floor(hash(`rainstart:${day}`) * 70)
  const mod = minuteOf(minute)
  return mod >= start && mod < start + 80
}

export function bumpAgent(sim: Sim, id: string) {
  const a = agentById(sim, id)
  if (!a) return
  a.needs.fatigue = clamp(a.needs.fatigue + 0.12)
  a.flags.hurtUntil = sim.minute + 20
  a.relations.player = (a.relations.player ?? 0) - 26
  a.flags.following = false
  pushMemory(a, sim.minute, "hurt", `被${sim.player.name}的車撞到。這件事我記下了。`)
  a.goal = null
  sim.alert = Math.min(3, sim.alert + 0.75)
  headline(sim, `${a.name}被撞到了，附近有人在看車牌。`)
}

export function hornNear(sim: Sim, x: number, z: number) {
  for (const a of sim.agents) {
    if (dist(a, { x, z }) > 8) continue
    if (a.traits.patience > 0.7) continue
    const recent = a.memory.some((m) => m.kind === "horn" && sim.minute - m.t < 10)
    if (recent) continue
    a.relations.player = (a.relations.player ?? 0) - 4
    pushMemory(a, sim.minute, "horn", `${sim.player.name}在我旁邊按喇叭。`)
  }
}

export function whereHint(sim: Sim, id: string): string {
  const a = agentById(sim, id)
  if (!a) return "西門町裡"
  let best = "這一帶"
  let bestD = 1e9
  for (const p of sim.places) {
    if (p.cat === "shop" || p.cat === "home") continue
    const d = dist(a, p)
    if (d < bestD) {
      bestD = d
      best = p.name
    }
  }
  if (bestD < 16) return `${best}門口`
  if (bestD < 42) return `${best}附近`
  return `${best}那一側`
}

export async function runCatchUp(sim: Sim, from: number, to: number, onProgress?: (ratio: number) => void) {
  sim.minute = from
  const total = Math.max(1, to - from)
  let done = 0
  while (sim.minute < to - 0.01) {
    const chunkEnd = Math.min(to, sim.minute + 6)
    while (sim.minute < chunkEnd - 0.01) stepMinutes(sim, 1)
    done = sim.minute - from
    onProgress?.(Math.min(1, done / total))
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}
