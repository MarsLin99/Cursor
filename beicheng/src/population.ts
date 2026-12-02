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

  // 擴增西門町常駐與晚間逛街人潮（總人口約 115 位真實獨立模擬市民，讓徒步區與紅樓廣場充滿人氣）
  const extraSurnames = ["陳", "林", "黃", "張", "李", "王", "吳", "劉", "蔡", "楊", "許", "鄭", "謝", "郭", "洪", "邱", "曾", "廖", "賴", "徐", "周", "葉", "蘇", "莊", "呂", "江", "何", "蕭", "羅", "高"]
  const extraGivenM = ["宇軒", "承翰", "冠宇", "柏翰", "宥翔", "子豪", "俊傑", "哲維", "家瑋", "志豪", "建宏", "宗翰", "品宇", "昱廷", "彥廷", "晨曦", "峻豪", "柏宇", "廷宇", "凱文", "宏達", "明翰", "書豪", "威廷", "冠廷", "仁傑", "政宇", "奕辰", "耀文", "信宏"]
  const extraGivenF = ["怡君", "雅婷", "佳穎", "詩涵", "品妤", "語彤", "芷晴", "宜蓁", "欣怡", "韻如", "佩珊", "郁婷", "思穎", "心怡", "沛恩", "芸熙", "羽彤", "子晴", "若涵", "筱婷", "映彤", "佳蓉", "婉婷", "靜怡", "惠雯", "千惠", "嘉欣", "巧玲", "采妮", "曼妮"]
  const extraRoles: { role: string; minAge: number; maxAge: number; job: "food" | "shop" | "cinema" | "none" | "police" | "hotel"; shift: [number, number] | null }[] = [
    { role: "潮流穿搭客", minAge: 18, maxAge: 28, job: "none", shift: null },
    { role: "大學生", minAge: 19, maxAge: 24, job: "none", shift: null },
    { role: "高中生", minAge: 16, maxAge: 18, job: "none", shift: null },
    { role: "遊客", minAge: 20, maxAge: 42, job: "hotel", shift: null },
    { role: "觀光客", minAge: 22, maxAge: 52, job: "hotel", shift: null },
    { role: "上班族", minAge: 25, maxAge: 46, job: "shop", shift: [9, 17.5] },
    { role: "手搖飲店員", minAge: 19, maxAge: 27, job: "food", shift: [13, 22] },
    { role: "美妝店員", minAge: 21, maxAge: 32, job: "shop", shift: [13, 22] },
    { role: "外送員", minAge: 22, maxAge: 44, job: "food", shift: [11, 21] },
    { role: "攝影師", minAge: 23, maxAge: 38, job: "none", shift: null },
    { role: "街頭藝人", minAge: 20, maxAge: 35, job: "none", shift: null },
    { role: "直播主", minAge: 19, maxAge: 29, job: "none", shift: null },
    { role: "設計師", minAge: 24, maxAge: 37, job: "shop", shift: [11, 19.5] },
    { role: "廚師", minAge: 26, maxAge: 50, job: "food", shift: [11, 21] },
    { role: "影城員工", minAge: 20, maxAge: 34, job: "cinema", shift: [14, 23] },
    { role: "退休", minAge: 60, maxAge: 74, job: "none", shift: null },
    { role: "警察", minAge: 26, maxAge: 46, job: "police", shift: [14, 23] },
    { role: "工班", minAge: 28, maxAge: 54, job: "none", shift: [8, 17] },
  ]

  const colors = [
    "#d64550",
    "#2f6f9f",
    "#3a8f6e",
    "#d98a2b",
    "#6c5ce7",
    "#e0569c",
    "#2d3436",
    "#c07b52",
    "#3c7a89",
    "#8e44ad",
    "#b84a39",
    "#4a6fa5",
    "#6b8e4e",
    "#c9a227",
    "#475569",
    "#9b4d6d",
  ]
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

  // 西門町核心熱門景點（讓相當比例的逛街與觀光人潮自然集中在漢中街／峨眉街／西門紅樓／六號出口周邊）
  const coreSpots = places.filter(
    (p) =>
      p.cat !== "home" &&
      Math.hypot(p.x - 10, p.z - 0) < 155,
  )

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

  // 新增 80 位各具裝扮與生活節奏的西門町街頭人潮
  const usedNames = new Set(agents.map((a) => a.name))
  for (let i = 0; i < 80; i++) {
    const sex: "m" | "f" = i % 2 === 0 ? "f" : "m"
    const sur = extraSurnames[(i * 7 + 3) % extraSurnames.length]
    const pool = sex === "f" ? extraGivenF : extraGivenM
    let fullName = `${sur}${pool[(i * 5 + 2) % pool.length]}`
    if (usedNames.has(fullName)) fullName = `${sur}${pool[(i * 11 + 7) % pool.length]}`
    usedNames.add(fullName)

    const spec = extraRoles[i % extraRoles.length]
    const hAge = hash(`extra-age:${i}`)
    const age = spec.minAge + Math.floor(hAge * (spec.maxAge - spec.minAge + 1))
    const home = spec.job === "hotel" ? (hotels[i % Math.max(1, hotels.length)] ?? homeAt(i + 20)) : homeAt(i + 37)
    let job: Place | undefined
    if (spec.job === "food") job = food[(i * 5 + 1) % Math.max(1, food.length)]
    else if (spec.job === "shop") job = shops[(i * 7 + 2) % Math.max(1, shops.length)]
    else if (spec.job === "cinema") job = cinemas[i % Math.max(1, cinemas.length)]
    else if (spec.job === "police") job = police[i % Math.max(1, police.length)] ?? red
    else if (spec.job === "hotel") job = hotels[i % Math.max(1, hotels.length)]

    // 讓多數逛街、學生、遊客與外送員直接從西門町核心商圈出發，一進城就看見熙來攘往的真實人潮
    const startPlace = coreSpots.length && i < 58 ? coreSpots[(i * 7 + 3) % coreSpots.length] : home
    const a = baseAgent(
      {
        id: `crowd-${i}`,
        name: fullName,
        age,
        role: spec.role,
        sex,
        color: spec.role === "警察" ? "#1d4e89" : colors[(i + 5) % colors.length],
        story: false,
        x: startPlace.x,
        z: startPlace.z,
        jobPlaceId: spec.shift ? (job?.id ?? null) : null,
        shift: spec.shift,
        favoritePlaceId: food.length ? food[(i * 11 + 2) % food.length].id : null,
        hasScooter: spec.role === "外送員" || spec.role === "警察" || (age >= 20 && hash(`sc-ex:${i}`) > 0.72),
        traits: {
          night: spec.role === "潮流穿搭客" || spec.role === "直播主" || spec.role === "大學生" ? 0.72 + hash(`tn:${i}`) * 0.25 : hash(`tn:${i}`),
          social: 0.45 + hash(`ts:${i}`) * 0.5,
          patience: hash(`tp:${i}`),
          foodie: 0.35 + hash(`tf:${i}`) * 0.6,
        },
        money:
          spec.role === "遊客" || spec.role === "觀光客"
            ? 1500 + (i % 7) * 200
            : spec.role === "高中生" || spec.role === "大學生"
              ? 220 + (i % 6) * 60
              : 450 + (i % 9) * 140,
      },
      home,
    )
    agents.push(a)
  }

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
