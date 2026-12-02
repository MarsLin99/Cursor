import type { NavGrid } from "./nav"
import { nearestFree } from "./nav"
import type { Agent, GameMap, Place } from "./types"
import { DAYS_PER_YEAR, hash, tagPrice } from "./types"

const LIN = "npc-lin"
const CHEN = "npc-chen"
const ZHOU = "npc-zhou"
const GAO = "npc-gao"
const WU = "npc-wu"

export const STORY = { lin: LIN, chen: CHEN, zhou: ZHOU, gao: GAO, wu: WU }

function byName(places: Place[], part: string, cat?: Place["cat"]): Place | undefined {
  return places.find((p) => p.name.includes(part) && (!cat || p.cat === cat)) ?? places.find((p) => p.name.includes(part))
}

function snap(nav: NavGrid, x: number, z: number): { x: number; z: number } {
  return nearestFree(nav, x, z, 10) ?? { x, z }
}

export function loadPlaces(map: GameMap, nav: NavGrid): { places: Place[]; homes: Place[] } {
  const places: Place[] = map.places.map((p) => {
    const s = snap(nav, p.x, p.z)
    return { ...p, x: s.x, z: s.z, price: tagPrice(p) }
  })
  const homes: Place[] = map.homes.map((h) => {
    const s = snap(nav, h.x, h.z)
    return { id: h.id, name: h.name || "公寓", cat: "home", x: s.x, z: s.z, price: 0 }
  })
  for (const h of homes) {
    if (!places.some((p) => p.id === h.id)) places.push(h)
  }
  return { places, homes }
}

function baseAgent(partial: Pick<Agent, "id" | "name" | "age" | "role" | "color"> & Partial<Agent>, home: Place): Agent {
  const n = hash(partial.id)
  return {
    homeId: home.id,
    jobPlaceId: null,
    shift: null,
    traits: {
      night: partial.traits?.night ?? hash(partial.id + ":n"),
      social: partial.traits?.social ?? hash(partial.id + ":s"),
      patience: partial.traits?.patience ?? hash(partial.id + ":p"),
      foodie: partial.traits?.foodie ?? hash(partial.id + ":f"),
    },
    needs: partial.needs ?? {
      hunger: 0.35 + hash(partial.id + ":h") * 0.2,
      fatigue: 0.22 + hash(partial.id + ":e") * 0.18,
      social: 0.15 + hash(partial.id + ":so") * 0.2,
      fun: 0.18 + hash(partial.id + ":fn") * 0.2,
      bladder: 0.2 + hash(partial.id + ":b") * 0.15,
    },
    money: partial.money ?? 280 + Math.floor(n * 900),
    x: home.x,
    z: home.z,
    yaw: n * Math.PI * 2,
    goal: null,
    memory: [],
    relations: {},
    flags: { hurtUntil: 0, waitingMission: null, abandoned: null, following: false, argued: [] },
    favoritePlaceId: null,
    hasScooter: partial.hasScooter ?? hash(partial.id + ":sc") > 0.42,
    riding: false,
    story: partial.story ?? false,
    sex: partial.sex ?? (hash(partial.id + ":sex") > 0.5 ? "m" : "f"),
    bornMinute: partial.bornMinute ?? -Math.max(0, partial.age) * DAYS_PER_YEAR * 1440,
    partnerId: partial.partnerId ?? null,
    parentIds: partial.parentIds ?? [],
    childIds: partial.childIds ?? [],
    pregnantUntil: partial.pregnantUntil ?? null,
    conceiveAfter: partial.conceiveAfter ?? 0,
    lifeLog: partial.lifeLog ?? [],
    ...partial,
  }
}

export function buildPopulation(places: Place[], homes: Place[]): Agent[] {
  const homeAt = (i: number) => homes[i % homes.length]
  const food = places.filter((p) => p.cat === "food")
  const shops = places.filter((p) => p.cat === "shop" || p.cat === "convenience")
  const cinemas = places.filter((p) => p.cat === "cinema")
  const hotels = places.filter((p) => p.cat === "hotel")
  const police = places.filter((p) => p.cat === "police")
  const azong = byName(places, "阿宗", "food") ?? food[0]
  const laotian = byName(places, "老天祿", "food") ?? food[1] ?? food[0]
  const eslite = byName(places, "雜誌瘋") ?? byName(places, "誠品") ?? shops[0]
  const cinema = byName(places, "喜滿客") ?? byName(places, "秀泰") ?? cinemas[0]
  const station = byName(places, "捷運西門站") ?? byName(places, "西門紅樓")
  const red = byName(places, "西門紅樓") ?? places[0]

  const linHome = homes[3] ?? homes[0]
  const chenHome = homes[8] ?? homes[0]
  const zhouHome = hotels[2] ? { ...hotels[2], cat: "home" as const, price: 0 } : homes[1]
  if (!places.includes(zhouHome) && !homes.includes(zhouHome)) homes.push(zhouHome)

  const lin = baseAgent(
    {
      id: LIN,
      name: "林曉恩",
      age: 27,
      role: "雜誌編輯",
      color: "#ff4d6d",
      story: true,
      sex: "f",
      jobPlaceId: eslite?.id ?? null,
      shift: [11, 20.5],
      favoritePlaceId: azong?.id ?? null,
      hasScooter: false,
      traits: { night: 0.35, social: 0.58, patience: 0.42, foodie: 0.8 },
      money: 640,
    },
    linHome,
  )
  const chen = baseAgent(
    {
      id: CHEN,
      name: "陳子謙",
      age: 26,
      role: "影城工讀",
      color: "#4d7cff",
      story: true,
      sex: "m",
      jobPlaceId: cinema?.id ?? null,
      shift: [12, 22],
      hasScooter: true,
      traits: { night: 0.7, social: 0.66, patience: 0.48, foodie: 0.4 },
      money: 420,
    },
    chenHome,
  )
  const zhou = baseAgent(
    {
      id: ZHOU,
      name: "周安安",
      age: 20,
      role: "大學生",
      color: "#ffd166",
      story: true,
      sex: "f",
      jobPlaceId: eslite?.id ?? null,
      shift: [9, 12],
      hasScooter: false,
      traits: { night: 0.74, social: 0.5, patience: 0.55, foodie: 0.62 },
      money: 160,
    },
    zhouHome,
  )
  const gao = baseAgent(
    {
      id: GAO,
      name: "高叔",
      age: 54,
      role: "滷味老闆",
      color: "#e07a3d",
      story: true,
      sex: "m",
      jobPlaceId: laotian?.id ?? null,
      shift: [16, 23.5],
      favoritePlaceId: laotian?.id ?? null,
      hasScooter: true,
      traits: { night: 0.4, social: 0.32, patience: 0.28, foodie: 0.5 },
      money: 980,
    },
    homes[12] ?? homes[0],
  )
  const wu = baseAgent(
    {
      id: WU,
      name: "吳大姐",
      age: 48,
      role: "麵店員工",
      color: "#c77dff",
      story: true,
      sex: "f",
      jobPlaceId: azong?.id ?? null,
      shift: [11, 21.5],
      favoritePlaceId: azong?.id ?? null,
      hasScooter: false,
      traits: { night: 0.2, social: 0.61, patience: 0.5, foodie: 0.7 },
      money: 540,
    },
    homes[15] ?? homes[0],
  )

  const named: { name: string; age: number; role: string; shift: [number, number] | null; job: "food" | "shop" | "cinema" | "none" | "police" | "hotel" }[] = [
    { name: "張巡佐", age: 41, role: "警察", shift: [15, 25], job: "police" },
    { name: "李佩琪", age: 33, role: "警察", shift: [8, 17], job: "police" },
    { name: "黃品妍", age: 22, role: "服飾店員", shift: [13, 22], job: "shop" },
    { name: "蔡承恩", age: 24, role: "服飾店員", shift: [12, 21], job: "shop" },
    { name: "許家豪", age: 29, role: "廚師", shift: [11, 21], job: "food" },
    { name: "鄭雅筑", age: 31, role: "咖啡師", shift: [8, 17], job: "food" },
    { name: "劉子墨", age: 19, role: "大學生", shift: [13, 21], job: "shop" },
    { name: "陳品叡", age: 21, role: "大學生", shift: null, job: "none" },
    { name: "林可恩", age: 23, role: "遊客", shift: null, job: "none" },
    { name: "王小菲", age: 25, role: "遊客", shift: null, job: "none" },
    { name: "佐藤蓮", age: 28, role: "遊客", shift: null, job: "none" },
    { name: "朴智恩", age: 24, role: "遊客", shift: null, job: "none" },
    { name: "吳建志", age: 36, role: "銀行員", shift: [9, 16.5], job: "shop" },
    { name: "郭美惠", age: 44, role: "藥妝店員", shift: [12, 21], job: "shop" },
    { name: "謝明哲", age: 39, role: "外送員", shift: [11, 20], job: "food" },
    { name: "楊淑芬", age: 62, role: "退休", shift: null, job: "none" },
    { name: "羅文雄", age: 67, role: "退休", shift: null, job: "none" },
    { name: "簡立偉", age: 30, role: "影城員工", shift: [14, 23], job: "cinema" },
    { name: "曹心妤", age: 27, role: "書店店員", shift: [11, 20], job: "shop" },
    { name: "馬克", age: 34, role: "背包客", shift: null, job: "hotel" },
    { name: "何品萱", age: 18, role: "高中生", shift: null, job: "none" },
    { name: "賴俊宇", age: 32, role: "美髮師", shift: [12, 21], job: "shop" },
    { name: "范家寧", age: 26, role: "櫃姐", shift: [13, 22], job: "shop" },
    { name: "石國華", age: 58, role: "計程車司機", shift: [7, 15], job: "none" },
    { name: "溫蒂", age: 29, role: "英文老師", shift: [10, 18], job: "shop" },
    { name: "江柏霖", age: 23, role: "直播主", shift: null, job: "none" },
    { name: "白冰", age: 22, role: "交換學生", shift: null, job: "none" },
    { name: "邱士傑", age: 45, role: "水電行", shift: [9, 18], job: "none" },
    { name: "宋雨桐", age: 20, role: "工讀生", shift: [17, 23], job: "food" },
    { name: "韓志明", age: 38, role: "唱片行", shift: [13, 22], job: "shop" },
  ]

  const colors = ["#7bdff2", "#b2f7ef", "#f1c0e8", "#cfbaf0", "#a3c4f3", "#90dbf4", "#98f5e1", "#fde4cf", "#ffcfd2", "#fbf8cc", "#b9fbc0", "#8eecf5"]
  const agents: Agent[] = [lin, chen, zhou, gao, wu]
  const femaleNames = new Set([
    "李佩琪",
    "黃品妍",
    "鄭雅筑",
    "林可恩",
    "王小菲",
    "朴智恩",
    "郭美惠",
    "楊淑芬",
    "曹心妤",
    "何品萱",
    "范家寧",
    "溫蒂",
    "白冰",
    "宋雨桐",
  ])
  named.forEach((spec, i) => {
    const home = spec.job === "hotel" ? (hotels[i % Math.max(1, hotels.length)] ?? homeAt(i)) : homeAt(i + 4)
    let job: Place | undefined
    if (spec.job === "food") job = food[(i * 3) % Math.max(1, food.length)]
    else if (spec.job === "shop") job = shops[(i * 5) % Math.max(1, shops.length)]
    else if (spec.job === "cinema") job = cinemas[i % Math.max(1, cinemas.length)]
    else if (spec.job === "police") job = police[i % Math.max(1, police.length)] ?? red
    else if (spec.job === "hotel") job = hotels[i % Math.max(1, hotels.length)]
    const a = baseAgent(
      {
        id: `npc-${i}`,
        name: spec.name,
        age: spec.age,
        role: spec.role,
        sex: femaleNames.has(spec.name) ? "f" : "m",
        color: spec.job === "police" ? "#1d4e89" : colors[i % colors.length],
        story: false,
        jobPlaceId: spec.shift ? (job?.id ?? null) : null,
        shift: spec.shift,
        favoritePlaceId: food.length ? food[(i * 7) % food.length].id : null,
        hasScooter: spec.role === "警察" || spec.role === "外送員" || hash(spec.name) > 0.5,
        traits: {
          night: spec.role === "直播主" || spec.role === "大學生" ? 0.75 : hash(spec.name + "n"),
          social: hash(spec.name + "s"),
          patience: spec.role === "警察" ? 0.46 : hash(spec.name + "p"),
          foodie: hash(spec.name + "f"),
        },
        money: spec.role === "遊客" || spec.role === "背包客" ? 1600 : spec.role === "大學生" || spec.role === "高中生" ? 180 : 400 + i * 17,
      },
      home,
    )
    if (spec.role === "警察") a.role = "警察"
    agents.push(a)
  })

  // 讓早晨的記憶有起點。之後的行程由模擬自己長出來。
  for (const a of agents) {
    a.memory.push({
      t: 8 * 60,
      day: 0,
      kind: "wake",
      text: a.role === "遊客" || a.role === "背包客" || a.role === "交換學生" ? "在西門町的旅館醒來，今天沒有班表。" : "在西門町醒來。",
    })
  }

  // 周安安的家若是旅館，確保地點在清單裡，護送任務才有門口。
  if (station && zhou) {
    zhou.memory[0].text = "早上從旅館出來，想在西門町晃到捷運末班。"
  }
  seedFamilies(agents)
  return agents
}

function couple(agents: Agent[], aName: string, bName: string, pregnant: boolean) {
  const a = agents.find((item) => item.name === aName)
  const b = agents.find((item) => item.name === bName)
  if (!a || !b) return
  a.sex = "m"
  b.sex = "f"
  a.partnerId = b.id
  b.partnerId = a.id
  a.homeId = b.homeId
  a.x = b.x
  a.z = b.z
  a.relations[b.id] = 36
  b.relations[a.id] = 36
  a.lifeLog.push(`跟${b.name}住在一起。`)
  b.lifeLog.push(`跟${a.name}住在一起。`)
  if (pregnant) {
    b.pregnantUntil = 1 * 1440 + 11 * 60
    b.lifeLog.push("懷孕了，預產期就在明天中午前後。")
    a.lifeLog.push(`${b.name}懷孕了，預產期就在明天中午前後。`)
  }
}

function seedFamilies(agents: Agent[]) {
  couple(agents, "許家豪", "鄭雅筑", true)
  couple(agents, "賴俊宇", "范家寧", false)
}
