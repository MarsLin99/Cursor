import { nearestFree, type NavGrid } from "./nav"
import type { Agent, Goal, Place } from "./types"
import {
  DAYS_PER_YEAR,
  PREGNANCY_DAYS,
  ageText,
  clamp,
  dayOf,
  dist,
  hash,
  hourOf,
  isWeekend,
  livedYears,
  yearOf,
} from "./types"

/** 人口到這裡就先不再懷孕，避免一座街塞滿。 */
export const POP_CAP = 68

export interface Civic {
  births: number
  log: string[]
  debt: Record<string, number>
  rushDay: number
  built: number
  seeded: boolean
}

export interface CitySim {
  minute: number
  agents: Agent[]
  places: Place[]
  headlines: string[]
  nav: NavGrid
  civic?: Civic
  traffic?: number
}

const GIVEN_F = ["安安", "品恩", "子晴", "可寧", "詠心", "庭瑜", "詩涵", "依晨", "知夏", "以恩"]
const GIVEN_M = ["子謙", "承恩", "柏宇", "品睿", "家豪", "宥廷", "冠宇", "昱辰", "和", "沐"]
const SHOP_NAMES = ["巷口小館", "舊衣店", "租書店", "文具行", "飲料鋪", "花店"]

function years(a: Agent, minute: number): number {
  return livedYears(a.bornMinute, a.age, minute)
}

function remember(a: Agent, minute: number, kind: string, text: string, extra?: { placeId?: string; otherId?: string }) {
  a.memory.push({ t: minute, day: dayOf(minute), kind, text, ...extra })
  if (a.memory.length > 36) a.memory.splice(0, a.memory.length - 36)
}

function note(sim: CitySim, text: string) {
  sim.headlines.push(text)
  if (sim.headlines.length > 16) sim.headlines.splice(0, sim.headlines.length - 16)
  if (!sim.civic) return
  sim.civic.log.push(text)
  if (sim.civic.log.length > 24) sim.civic.log.splice(0, sim.civic.log.length - 24)
}

function lifeNote(a: Agent, text: string) {
  a.lifeLog.push(text)
  if (a.lifeLog.length > 14) a.lifeLog.splice(0, a.lifeLog.length - 14)
}

export function normalizeAgent(a: Agent) {
  if (a.sex !== "f" && a.sex !== "m") a.sex = hash(a.id + ":sex") > 0.5 ? "m" : "f"
  if (typeof a.bornMinute !== "number") a.bornMinute = -Math.max(0, a.age) * DAYS_PER_YEAR * 1440
  a.partnerId = a.partnerId ?? null
  a.parentIds = a.parentIds ?? []
  a.childIds = a.childIds ?? []
  a.pregnantUntil = a.pregnantUntil ?? null
  a.conceiveAfter = a.conceiveAfter ?? 0
  a.lifeLog = a.lifeLog ?? []
}

function goal(
  kind: Goal["kind"],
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

function spotNear(sim: CitySim, x: number, z: number): { x: number; z: number } | null {
  return nearestFree(sim.nav, x, z, 14)
}

export function ensureCivic(sim: CitySim) {
  if (!sim.civic) {
    sim.civic = { births: 0, log: [], debt: {}, rushDay: -1, built: 0, seeded: false }
  }
  const civic = sim.civic
  if (civic.seeded) return
  civic.seeded = true
  for (const p of sim.places) {
    if (p.cat === "food" || p.cat === "shop" || p.cat === "convenience" || p.cat === "cinema" || p.cat === "karaoke" || p.cat === "fun") {
      if (p.till === undefined) p.till = 700 + Math.floor(hash(p.id + ":till") * 900)
    }
  }
  if (!sim.places.some((p) => p.id === "school-ximen")) {
    const anchor = sim.places.find((p) => p.cat === "home") ?? sim.places[0]
    if (anchor) {
      const spot = spotNear(sim, anchor.x + 10, anchor.z - 6)
      if (spot) {
        sim.places.push({ id: "school-ximen", name: "西門國小", cat: "school", x: spot.x, z: spot.z, price: 0, till: 0 })
      }
    }
  }
  const seeds: { name: string; project: Place["project"]; need: number; dx: number; dz: number }[] = [
    { name: "漢中街候車亭工程", project: "stop", need: 4, dx: 6, dz: 2 },
    { name: "成都路店面工程", project: "shop", need: 6, dx: -8, dz: 7 },
    { name: "峨眉街公寓工程", project: "home", need: 8, dx: 4, dz: -9 },
  ]
  const anchor = sim.places.find((p) => p.cat === "home") ?? sim.places[0]
  if (anchor) {
    seeds.forEach((spec, i) => {
      const spot = spotNear(sim, anchor.x + spec.dx, anchor.z + spec.dz)
      if (!spot) return
      sim.places.push({
        id: `site-${i}`,
        name: spec.name,
        cat: "site",
        x: spot.x,
        z: spot.z,
        price: 0,
        labor: 0,
        need: spec.need,
        project: spec.project,
        till: 0,
      })
    })
  }
  const crew = sim.agents.find((a) => a.name === "邱士傑")
  const first = sim.places.find((p) => p.cat === "site" && !p.shut)
  if (crew && first) {
    crew.jobPlaceId = first.id
    crew.shift = [8, 17]
    crew.role = "工班"
    lifeNote(crew, `今天起在${first.name}上工。`)
  }
}

function agentById(sim: CitySim, id: string | null | undefined): Agent | undefined {
  if (!id) return undefined
  return sim.agents.find((a) => a.id === id)
}

function motherOf(sim: CitySim, child: Agent): Agent | undefined {
  return agentById(sim, child.parentIds[0]) ?? agentById(sim, child.parentIds[1])
}

export function decideYoung(a: Agent, sim: CitySim): Goal | null {
  const age = years(a, sim.minute)
  if (age >= 18) return null
  const minute = sim.minute
  const hour = hourOf(minute)
  const home = sim.places.find((p) => p.id === a.homeId)
  const hx = home?.x ?? a.x
  const hz = home?.z ?? a.z
  const parent = motherOf(sim, a)

  if (age < 1 || (age < 3 && a.needs.fatigue > 0.55) || hour >= 20 || hour < 7) {
    if (a.needs.fatigue > 0.42 || hour >= 20 || hour < 7) {
      return goal("sleep", "回家睡覺", hx, hz, 80, a.homeId)
    }
  }

  if (a.needs.hunger > 0.62) {
    if (parent && dist(a, parent) < 10) return goal("wait", "肚子餓，等家裡的人", a.x, a.z, 6)
    if (parent) return goal("accompany", `去找${parent.name}`, parent.x, parent.z, 4, undefined, parent.id)
    return goal("eat", "回家吃", hx, hz, 16, a.homeId)
  }

  if (age < 3 && parent) {
    if (dist(a, parent) > 5) return goal("accompany", `跟著${parent.name}`, parent.x, parent.z, 5, undefined, parent.id)
    return goal("wander", `在${parent.name}旁邊玩`, parent.x, parent.z, 8, undefined, parent.id)
  }

  if (age >= 6 && (age < 13 || hour < 16)) {
    const school = sim.places.find((p) => p.cat === "school" && !p.shut)
    if (school && !isWeekend(minute) && hour >= 7.3 && hour < 16.2 && a.needs.hunger < 0.78) {
      const study = goal("study", `去${school.name}上課`, school.x, school.z, 46, school.id)
      const via = commuteVia(sim, a, school)
      if (via) {
        study.viaX = via.x
        study.viaZ = via.z
      }
      return study
    }
  }

  if (age >= 15 && a.jobPlaceId && a.shift && hour >= a.shift[0] && hour < a.shift[1] && a.needs.hunger < 0.75) {
    const job = sim.places.find((p) => p.id === a.jobPlaceId)
    if (job && !job.shut) return goal("work", `去${job.name}打工`, job.x, job.z, 30, job.id)
  }

  if (a.needs.bladder > 0.75) return goal("toilet", "回家上洗手間", hx, hz, 6, a.homeId)

  const play = sim.places.find((p) => p.cat === "landmark") ?? home
  if (play && age >= 3) return goal("wander", `去${play.name}玩`, play.x, play.z, 12, play.id)
  return goal("wander", "在家附近玩", hx, hz, 10, a.homeId)
}

export function careOption(a: Agent, sim: CitySim): { score: number; goal: Goal } | null {
  if (years(a, sim.minute) < 18) return null
  if (a.needs.hunger > 0.86 || a.needs.fatigue > 0.92) return null
  let best: Agent | null = null
  let bestScore = 0
  for (const id of a.childIds) {
    const child = agentById(sim, id)
    if (!child) continue
    const age = years(child, sim.minute)
    if (age >= 6) continue
    let score = 0
    if (child.needs.hunger > 0.6) score += 1.15 + child.needs.hunger
    if (age < 3 && dist(a, child) > 18) score += 1.35
    if (child.goal?.kind === "wait") score += 0.4
    if (score > bestScore) {
      bestScore = score
      best = child
    }
  }
  if (!best || bestScore < 1.2) return null
  return {
    score: bestScore,
    goal: goal("care", `去看${best.name}`, best.x, best.z, 10, undefined, best.id),
  }
}

export function commuteVia(sim: CitySim, a: Agent, dest: { x: number; z: number }): { x: number; z: number } | null {
  if (a.hasScooter || years(a, sim.minute) < 6) return null
  const far = Math.hypot(a.x - dest.x, a.z - dest.z)
  if (far < 78) return null
  let best: Place | null = null
  let bestD = 1e9
  for (const p of sim.places) {
    if (p.shut) continue
    if (!p.name.includes("捷運") && !p.name.includes("候車")) continue
    const d = Math.hypot(p.x - a.x, p.z - a.z)
    if (d < bestD) {
      bestD = d
      best = p
    }
  }
  if (!best || bestD < 14 || bestD > far - 10) return null
  return { x: best.x, z: best.z }
}

export function noteSpend(place: Place | undefined, amount: number) {
  if (!place || amount <= 0 || place.cat === "home") return
  place.till = (place.till ?? 0) + amount
  place.visits = (place.visits ?? 0) + 1
}

export function noteSocial(sim: CitySim, a: Agent, other: Agent) {
  if (years(a, sim.minute) < 20 || years(other, sim.minute) < 20) return
  if (a.sex === other.sex) return
  const rel = a.relations[other.id] ?? 0
  if (!a.partnerId && !other.partnerId && rel >= 16 && years(a, sim.minute) < 46 && years(other, sim.minute) < 50) {
    if (hash(`${a.id}:${other.id}:pair:${dayOf(sim.minute)}`) > 0.42) pair(sim, a, other)
  }
  const woman = a.sex === "f" ? a : other.sex === "f" ? other : undefined
  const man = a.sex === "m" ? a : other.sex === "m" ? other : undefined
  if (!woman || !man || woman.partnerId !== man.id) return
  if (hash(`${woman.id}:${man.id}:baby:${dayOf(sim.minute)}`) < 0.62) startPregnancy(sim, woman, man)
}

export function pair(sim: CitySim, a: Agent, b: Agent) {
  a.partnerId = b.id
  b.partnerId = a.id
  if (!a.story && !b.story && a.homeId) b.homeId = a.homeId
  a.relations[b.id] = Math.max(a.relations[b.id] ?? 0, 24)
  b.relations[a.id] = Math.max(b.relations[a.id] ?? 0, 24)
  lifeNote(a, `跟${b.name}住在一起。`)
  lifeNote(b, `跟${a.name}住在一起。`)
  note(sim, `${a.name}和${b.name}開始住在一起。`)
}

export function startPregnancy(sim: CitySim, woman: Agent, man: Agent): boolean {
  if (woman.sex !== "f" || woman.pregnantUntil != null) return false
  if (sim.minute < woman.conceiveAfter) return false
  const age = years(woman, sim.minute)
  const mage = years(man, sim.minute)
  if (age < 20 || age > 42 || mage < 20 || mage > 52) return false
  if (sim.agents.length >= POP_CAP) return false
  if (woman.childIds.length >= 3) return false
  woman.pregnantUntil = sim.minute + PREGNANCY_DAYS * 1440
  lifeNote(woman, `懷孕了，預產期大約在六天後。孩子會是另一個自己過生活的人。`)
  lifeNote(man, `${woman.name}懷孕了。`)
  note(sim, `${woman.name}懷孕了。預產期約六天後，孩子出生後會自己長大。`)
  return true
}

function uniqueName(sim: CitySim, surname: string, given: string): string {
  let name = `${surname}${given}`
  let n = 2
  while (sim.agents.some((a) => a.name === name)) {
    name = `${surname}${given}${n}`
    n++
  }
  return name
}

export function deliverDue(sim: CitySim) {
  const due = sim.agents.filter((a) => a.pregnantUntil != null && sim.minute >= (a.pregnantUntil as number))
  for (const mother of due) {
    const father = agentById(sim, mother.partnerId)
    mother.pregnantUntil = null
    mother.conceiveAfter = sim.minute + 2 * 1440
    if (!sim.civic) ensureCivic(sim)
    const civic = sim.civic!
    civic.births += 1
    const sex: "f" | "m" = hash(`${mother.id}:born:${civic.births}`) > 0.5 ? "m" : "f"
    const surname = (father?.name ?? mother.name).slice(0, 1) || "林"
    const given = (sex === "f" ? GIVEN_F : GIVEN_M)[civic.births % 10]
    const name = uniqueName(sim, surname, given)
    const home = sim.places.find((p) => p.id === mother.homeId)
    const spot = spotNear(sim, mother.x + 0.6, mother.z + 0.4) ?? { x: mother.x, z: mother.z }
    const child: Agent = {
      id: `born-${civic.births}`,
      name,
      age: 0,
      role: "嬰兒",
      homeId: mother.homeId,
      jobPlaceId: null,
      shift: null,
      traits: {
        night: clamp(((mother.traits.night + (father?.traits.night ?? 0.4)) / 2) * 0.8 + hash(name + "n") * 0.2),
        social: clamp(((mother.traits.social + (father?.traits.social ?? 0.4)) / 2) * 0.75 + hash(name + "s") * 0.25),
        patience: clamp(((mother.traits.patience + (father?.traits.patience ?? 0.5)) / 2) * 0.8 + hash(name + "p") * 0.2),
        foodie: clamp(((mother.traits.foodie + (father?.traits.foodie ?? 0.5)) / 2) * 0.8 + hash(name + "f") * 0.2),
      },
      needs: { hunger: 0.45, fatigue: 0.35, social: 0.2, fun: 0.1, bladder: 0.15 },
      money: 0,
      x: spot.x,
      z: spot.z,
      yaw: hash(name) * Math.PI * 2,
      goal: null,
      memory: [],
      relations: { [mother.id]: 20 },
      flags: { hurtUntil: 0, waitingMission: null, abandoned: null, following: false, argued: [] },
      favoritePlaceId: null,
      hasScooter: false,
      riding: false,
      color: sex === "f" ? "#f4a3c2" : "#8ecae6",
      story: false,
      sex,
      bornMinute: sim.minute,
      partnerId: null,
      parentIds: [mother.id, father?.id ?? ""].filter(Boolean),
      childIds: [],
      pregnantUntil: null,
      conceiveAfter: 0,
      lifeLog: [],
    }
    if (father) child.relations[father.id] = 16
    lifeNote(child, `在西門町出生。父母是${mother.name}${father ? `和${father.name}` : ""}。`)
    remember(child, sim.minute, "born", `我出生了。這是我自己的人生，不是別人的循環。`)
    mother.childIds.push(child.id)
    mother.relations[child.id] = 30
    if (father) {
      father.childIds.push(child.id)
      father.relations[child.id] = 26
      lifeNote(father, `${name}出生了。`)
      remember(father, sim.minute, "birth", `${name}出生了。`, { otherId: child.id })
    }
    lifeNote(mother, `${name}出生了。`)
    remember(mother, sim.minute, "birth", `${name}出生了。我得顧著這個孩子。`, { otherId: child.id })
    sim.agents.push(child)
    note(sim, `${name}出生了，是${mother.name}${father ? `和${father.name}` : ""}的孩子。這個嬰兒是新的居民，會自己餓、自己睡、自己長大。`)
    if (home) remember(child, sim.minute, "home", `家在${home.name}。`, { placeId: home.id })
  }
}

function openShop(sim: CitySim): Place | undefined {
  return sim.places.find((p) => !p.shut && (p.cat === "shop" || p.cat === "food" || p.cat === "convenience") && (p.till ?? 0) > 80)
}

function milestone(sim: CitySim, a: Agent, age: number) {
  if (age === 1) {
    a.role = "幼兒"
    lifeNote(a, "滿一歲了，開始會在家附近自己走。")
    note(sim, `${a.name}滿一歲，開始自己走。`)
  } else if (age === 6) {
    a.role = "學童"
    lifeNote(a, "開始去西門國小。放學以後的時間是自己的。")
    note(sim, `${a.name}六歲，開始上學。`)
  } else if (age === 13) {
    a.role = "國中生"
    lifeNote(a, "上國中了。")
  } else if (age === 15) {
    const shop = openShop(sim)
    if (shop && !a.jobPlaceId) {
      a.jobPlaceId = shop.id
      a.shift = [17, 21]
      a.role = "工讀生"
      lifeNote(a, `放學後開始在${shop.name}打工。`)
      note(sim, `${a.name}開始在${shop.name}打工。`)
    }
  } else if (age === 18) {
    const shop = openShop(sim)
    a.hasScooter = hash(a.id + ":grown") > 0.45
    if (shop) {
      a.jobPlaceId = shop.id
      a.shift = hash(a.id + ":shift") > 0.5 ? [11, 20] : [13, 22]
      a.role = shop.cat === "food" ? "餐飲店員" : "店員"
      lifeNote(a, `成年了，自己排班，在${shop.name}上班。`)
      note(sim, `${a.name}成年了，開始在${shop.name}上班。`)
    } else {
      a.jobPlaceId = null
      a.shift = null
      a.role = "待業"
      lifeNote(a, "成年了，還沒找到班。")
      note(sim, `${a.name}成年了，還在找工作。`)
    }
    const vacant = sim.places.find((p) => p.cat === "home" && !p.shut && !sim.agents.some((o) => o.homeId === p.id && o.id !== a.id && years(o, sim.minute) >= 18))
    if (vacant && years(a, sim.minute) >= 18) {
      a.homeId = vacant.id
      lifeNote(a, `搬到${vacant.name}。`)
    }
  } else if (age === 65) {
    a.jobPlaceId = null
    a.shift = null
    a.role = "退休"
    lifeNote(a, "從班表退下來，日子還是自己過。")
    note(sim, `${a.name}退休了。`)
  } else if (a.story) {
    lifeNote(a, `${age} 歲了。`)
  }
}

export function refreshAges(sim: CitySim) {
  const marks = [1, 6, 13, 15, 18, 65]
  for (const a of sim.agents) {
    const y = Math.floor(years(a, sim.minute))
    if (y <= a.age) continue
    const prev = a.age
    a.age = y
    for (const k of marks) {
      if (k > prev && k <= y) milestone(sim, a, k)
    }
  }
}

function commercial(p: Place): boolean {
  return p.cat === "food" || p.cat === "shop" || p.cat === "convenience" || p.cat === "cinema" || p.cat === "karaoke" || p.cat === "fun"
}

function startSite(sim: CitySim, near: { x: number; z: number }, project: "shop" | "home" | "stop", name: string, need: number) {
  const open = sim.places.filter((p) => p.cat === "site" && !p.shut).length
  if (open >= 2 || (sim.civic?.built ?? 0) >= 8) return
  const spot = spotNear(sim, near.x + 5, near.z + 3)
  if (!spot) return
  const id = `site-live-${sim.places.length}`
  sim.places.push({ id, name, cat: "site", x: spot.x, z: spot.z, price: 0, labor: 0, need, project, till: 0 })
  note(sim, `${name}開工了。`)
  const hire = sim.agents.find(
    (a) =>
      !a.story &&
      !a.jobPlaceId &&
      years(a, sim.minute) >= 20 &&
      years(a, sim.minute) < 60 &&
      a.role !== "警察" &&
      a.role !== "遊客" &&
      a.role !== "背包客" &&
      a.role !== "交換學生",
  )
  if (hire) {
    hire.jobPlaceId = id
    hire.shift = [8, 17]
    hire.role = "工班"
    lifeNote(hire, `被找去${name}。`)
  }
}

function finishSite(sim: CitySim, site: Place) {
  site.shut = true
  const civic = sim.civic
  if (civic) civic.built += 1
  const kind = site.project ?? "shop"
  const id = `built-${civic?.built ?? sim.places.length}`
  if (kind === "shop") {
    const name = SHOP_NAMES[(civic?.built ?? 1) % SHOP_NAMES.length]
    sim.places.push({
      id,
      name,
      cat: "shop",
      x: site.x,
      z: site.z,
      price: 140,
      till: 900,
      visits: 0,
    })
    note(sim, `${site.name}落成，${name}開張了。`)
    for (const a of sim.agents) {
      if (a.jobPlaceId === site.id) {
        a.jobPlaceId = id
        a.role = "店員"
        a.shift = [11, 20]
        lifeNote(a, `${name}開張，我改去那裡上班。`)
      }
    }
  } else if (kind === "home") {
    const name = `新建公寓${civic?.built ?? 1}`
    sim.places.push({ id, name, cat: "home", x: site.x, z: site.z, price: 0 })
    note(sim, `${site.name}落成，多了一戶${name}。`)
    for (const a of sim.agents) {
      if (a.jobPlaceId === site.id) {
        a.jobPlaceId = null
        a.shift = null
        a.role = "待業"
      }
    }
  } else {
    const name = site.name.replace("工程", "")
    sim.places.push({ id, name, cat: "landmark", x: site.x, z: site.z, price: 0 })
    note(sim, `${name}啟用了。沒騎車的人可以先走到這裡再轉車。`)
    for (const a of sim.agents) {
      if (a.jobPlaceId === site.id) {
        a.jobPlaceId = null
        a.shift = null
        a.role = "待業"
      }
    }
  }
}

export function noteShift(sim: CitySim, a: Agent, place: Place | undefined) {
  if (!place) return
  if (place.cat !== "site" || place.shut) {
    if (commercial(place)) place.till = (place.till ?? 0) - 40
    return
  }
  place.labor = (place.labor ?? 0) + 1
  remember(a, sim.minute, "build", `在${place.name}做了一陣，進度 ${place.labor}/${place.need ?? "?" }。`, { placeId: place.id })
  if (place.labor >= (place.need ?? 99)) finishSite(sim, place)
}

function rentOf(p: Place): number {
  if (p.cat === "cinema" || p.cat === "karaoke") return 80
  if (p.cat === "food") return 45
  return 30
}

function rollNight(sim: CitySim) {
  for (const woman of sim.agents) {
    if (woman.sex !== "f" || woman.pregnantUntil != null) continue
    if (!woman.partnerId) continue
    const man = agentById(sim, woman.partnerId)
    if (!man || man.homeId !== woman.homeId) continue
    if (hash(`night:${woman.id}:${dayOf(sim.minute)}`) < 0.4) startPregnancy(sim, woman, man)
  }
}

export function rollDay(sim: CitySim) {
  ensureCivic(sim)
  rollNight(sim)
  for (const p of sim.places) {
    if (!commercial(p) || p.shut) continue
    p.till = (p.till ?? 0) - rentOf(p)
    p.visits = 0
    const civic = sim.civic!
    if ((p.till ?? 0) < 0) civic.debt[p.id] = (civic.debt[p.id] ?? 0) + 1
    else civic.debt[p.id] = 0
    if ((civic.debt[p.id] ?? 0) >= 4) {
      p.shut = true
      note(sim, `${p.name}撐不下去，收了。`)
      for (const a of sim.agents) {
        if (a.jobPlaceId === p.id) {
          a.jobPlaceId = null
          a.shift = null
          if (years(a, sim.minute) >= 18 && years(a, sim.minute) < 65) a.role = "待業"
          lifeNote(a, `${p.name}收了，我沒班了。`)
          a.goal = null
        }
      }
    } else if ((p.till ?? 0) > 2200) {
      p.till = (p.till ?? 0) - 500
      startSite(sim, p, "shop", `${p.name}旁的加蓋工程`, 5)
    }
  }
  const homes = sim.places.filter((p) => p.cat === "home" && !p.shut)
  const crowding = homes.length > 0 ? sim.agents.length / homes.length : 9
  if (crowding > 2.1) {
    const near = homes[Math.floor(hash(`home:${dayOf(sim.minute)}`) * homes.length)] ?? homes[0]
    if (near) startSite(sim, near, "home", "西門新公寓工程", 7)
  }
  const pregnant = sim.agents.filter((a) => a.pregnantUntil != null).length
  note(sim, `新的一天。第${yearOf(sim.minute)}年，人口 ${sim.agents.length}${pregnant ? `，${pregnant} 人懷孕` : ""}。沒有人回到昨天的固定路線。`)
}

export function noteTraffic(sim: CitySim) {
  ensureCivic(sim)
  if (!sim.civic) return
  if ((sim.traffic ?? 0) < 6) return
  const day = dayOf(sim.minute)
  const hour = hourOf(sim.minute)
  if (hour < 7.4 || (hour >= 9.4 && hour < 17.2) || hour >= 19.3) return
  if (sim.civic.rushDay === day) return
  sim.civic.rushDay = day
  note(sim, "尖峰時間，沒騎車的人改走捷運和候車亭，機車在路上擠成一團。")
}

export function cityLines(sim: CitySim): string[] {
  const pregnant = sim.agents.filter((a) => a.pregnantUntil != null)
  const sites = sim.places.filter((p) => p.cat === "site" && !p.shut)
  const lines = [
    `人口 ${sim.agents.length}。這座城的一年有 ${DAYS_PER_YEAR} 天，一天還是從早到晚。`,
    pregnant.length
      ? pregnant.map((a) => `${a.name}懷孕中，約 ${Math.max(1, Math.ceil(((a.pregnantUntil ?? sim.minute) - sim.minute) / 1440))} 天後生產。`).join("")
      : "目前沒有人懷孕。成年人若住在一起，日子久了會自己生小孩。",
  ]
  if (sites.length) {
    lines.push(sites.map((s) => `${s.name} ${s.labor ?? 0}/${s.need ?? "?"}。`).join(" "))
  } else {
    lines.push("眼下沒有進行中的工程。店若賺了錢，或住家不夠，會再開工。")
  }
  for (const line of sim.civic?.log.slice(-6) ?? []) lines.push(line)
  return lines
}

export function describeAge(a: Agent, minute: number): string {
  return `${ageText(a.bornMinute, a.age, minute)}　${a.role}`
}
