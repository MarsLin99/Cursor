export const START_MINUTE = 17 * 60 + 40
export const CATCHUP_FROM = 8 * 60
/** 現實 1 秒等於遊戲內 15 秒。一小時約四分鐘。 */
export const GAME_SEC_PER_REAL = 15
/**
 * 城裡的一年有八天，每天仍是完整的 24 小時。
 * 懷孕六天，對應九個月。這樣日子會一直往前，人也看得到長大。
 */
export const DAYS_PER_YEAR = 8
export const PREGNANCY_DAYS = 6

export type PlaceCat =
  | "food"
  | "convenience"
  | "cinema"
  | "karaoke"
  | "fun"
  | "shop"
  | "police"
  | "hotel"
  | "worship"
  | "bank"
  | "landmark"
  | "home"
  | "school"
  | "site"

export interface Place {
  id: string
  name: string
  cat: PlaceCat
  x: number
  z: number
  price: number
  shut?: boolean
  till?: number
  visits?: number
  labor?: number
  need?: number
  project?: "shop" | "home" | "stop"
}

export interface Memory {
  t: number
  day: number
  kind: string
  text: string
  placeId?: string
  otherId?: string
}

export type GoalKind =
  | "sleep"
  | "eat"
  | "work"
  | "shop"
  | "fun"
  | "toilet"
  | "social"
  | "wander"
  | "wait"
  | "flee"
  | "pursue"
  | "follow"
  | "accompany"
  | "care"
  | "study"
  | "deliver"

export interface Goal {
  kind: GoalKind
  label: string
  placeId?: string
  otherId?: string
  x: number
  z: number
  stage: "go" | "do"
  doLeft: number
  path: { x: number; z: number }[]
  pathI: number
  anchorX: number
  anchorZ: number
  stuck: number
  viaX?: number
  viaZ?: number
}

export interface Agent {
  id: string
  name: string
  age: number
  role: string
  homeId: string
  jobPlaceId: string | null
  shift: [number, number] | null
  traits: { night: number; social: number; patience: number; foodie: number }
  needs: { hunger: number; fatigue: number; social: number; fun: number; bladder: number }
  money: number
  x: number
  z: number
  yaw: number
  goal: Goal | null
  memory: Memory[]
  relations: Record<string, number>
  flags: {
    hurtUntil: number
    waitingMission: string | null
    abandoned: string | null
    following: boolean
    argued: string[]
  }
  favoritePlaceId: string | null
  hasScooter: boolean
  riding: boolean
  color: string
  story: boolean
  sex: "f" | "m"
  bornMinute: number
  partnerId: string | null
  parentIds: string[]
  childIds: string[]
  pregnantUntil: number | null
  conceiveAfter: number
  lifeLog: string[]
}

export interface Player {
  name: string
  x: number
  z: number
  yaw: number
  money: number
  carrying: { item: string; label: string } | null
  mode: "foot" | "drive"
  vehicleId: string | null
  speed: number
}

export interface MapRoad {
  name: string
  kind: string
  width: number
  pts: [number, number][]
}

export interface MapBuilding {
  id: string
  name: string
  kind: string
  levels: number
  palette: string
  pts: [number, number][]
}

export interface GameMap {
  attribution: string
  area: string
  note: string
  spawn: { x: number; z: number; name: string }
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  roads: MapRoad[]
  buildings: MapBuilding[]
  places: { id: string; name: string; cat: PlaceCat; x: number; z: number }[]
  homes: { id: string; name: string; x: number; z: number }[]
  nav: { cell: number; ox: number; oz: number; w: number; h: number; bits: string }
}

export function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0) / 4294967296
}

export function clamp(n: number, a = 0, b = 1): number {
  return Math.max(a, Math.min(b, n))
}

export function dist(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.z - b.z)
}

export function dayOf(minute: number): number {
  return Math.floor(minute / 1440)
}

export function minuteOf(minute: number): number {
  return ((minute % 1440) + 1440) % 1440
}

export function hourOf(minute: number): number {
  return minuteOf(minute) / 60
}

export function yearOf(minute: number): number {
  return Math.floor(dayOf(minute) / DAYS_PER_YEAR) + 1
}

export function formatClock(minute: number): string {
  const day = dayOf(minute)
  const m = minuteOf(minute)
  const h = Math.floor(m / 60)
  const min = Math.floor(m % 60)
  const week = ["週三", "週四", "週五", "週六", "週日", "週一", "週二"][day % 7]
  return `第${yearOf(minute)}年 ${week} ${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`
}

export function isWeekend(minute: number): boolean {
  const w = dayOf(minute) % 7
  return w === 3 || w === 4
}

export function isRush(minute: number): boolean {
  const h = hourOf(minute)
  return (h >= 7.4 && h < 9.4) || (h >= 17.2 && h < 19.3)
}

export function livedYears(bornMinute: number | undefined, age: number, minute: number): number {
  if (bornMinute === undefined) return age
  return Math.max(0, (minute - bornMinute) / (DAYS_PER_YEAR * 1440))
}

export function ageText(bornMinute: number | undefined, age: number, minute: number): string {
  const y = livedYears(bornMinute, age, minute)
  const months = Math.floor(y * 12)
  if (months < 24) return `${months} 個月`
  return `${Math.floor(y)} 歲`
}

export function tagPrice(p: { id: string; name: string; cat: PlaceCat }): number {
  if (p.name.includes("阿宗")) return 90
  if (p.cat === "convenience") return 45
  if (p.cat === "cinema") return 260
  if (p.cat === "karaoke") return 380
  if (p.cat === "food") return 70 + Math.floor(hash(p.id) * 80)
  if (p.cat === "home") return 0
  if (p.cat === "shop") return 120 + Math.floor(hash(p.id) * 200)
  return 0
}

export function isOpen(p: Place, minute: number): boolean {
  if (p.shut) return false
  const h = hourOf(minute)
  if (p.cat === "site") return h >= 8 && h < 17 && dayOf(minute) % 7 !== 4
  if (p.cat === "school") return !isWeekend(minute) && h >= 7.5 && h < 16.5
  if (p.name.includes("阿宗") || p.name.includes("老天祿") || p.name.includes("楊桃冰")) {
    return h >= 11 && (h < 23.5 || h < 0.5)
  }
  switch (p.cat) {
    case "home":
    case "police":
    case "landmark":
    case "worship":
    case "hotel":
      return true
    case "convenience":
      return true
    case "bank":
      return h >= 9 && h < 15.5
    case "cinema":
      return h >= 10.5 && h < 23.8
    case "karaoke":
      return h >= 13 || h < 2
    case "fun":
      return h >= 12 && h < 23
    case "shop":
      return h >= 11 && h < 22
    case "food": {
      const late = hash(p.id + ":late") > 0.75
      if (late) return h >= 17 || h < 1.2 || (h >= 11.5 && h < 14.5)
      return h >= 10.5 && h < 21.5
    }
    default:
      return true
  }
}

export function inShift(hour: number, shift: [number, number] | null): boolean {
  if (!shift) return false
  const [a, b] = shift
  if (b > 24) return hour >= a || hour < b - 24
  return hour >= a && hour < b
}
