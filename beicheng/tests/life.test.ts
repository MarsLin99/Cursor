import { deliverDue, ensureCivic, noteShift, refreshAges, rollDay, startPregnancy } from "../src/life.ts"
import { makeOpenNav } from "../src/nav.ts"
import { decide, stepMinutes, type Sim } from "../src/sim.ts"
import { DAYS_PER_YEAR, dayOf, type Agent, type Place } from "../src/types.ts"

function place(partial: Partial<Place> & Pick<Place, "id" | "name" | "cat">): Place {
  return { x: 0, z: 0, price: 80, ...partial }
}

function agent(partial: Partial<Agent> & Pick<Agent, "id" | "name">): Agent {
  return {
    age: 30,
    role: "店員",
    homeId: "home",
    jobPlaceId: null,
    shift: null,
    traits: { night: 0.2, social: 0.4, patience: 0.6, foodie: 0.5 },
    needs: { hunger: 0.2, fatigue: 0.2, social: 0.2, fun: 0.2, bladder: 0.1 },
    money: 500,
    x: 0,
    z: 0,
    yaw: 0,
    goal: null,
    memory: [],
    relations: {},
    flags: { hurtUntil: 0, waitingMission: null, abandoned: null, following: false, argued: [] },
    favoritePlaceId: null,
    hasScooter: false,
    riding: false,
    color: "#fff",
    story: false,
    sex: "f",
    bornMinute: -30 * DAYS_PER_YEAR * 1440,
    partnerId: null,
    parentIds: [],
    childIds: [],
    pregnantUntil: null,
    conceiveAfter: 0,
    lifeLog: [],
    ...partial,
  }
}

function sim(agents: Agent[], places: Place[], minute = 10 * 60): Sim {
  return {
    minute,
    agents,
    places,
    nav: makeOpenNav(40, 40, 2, -20, -20),
    alert: 0,
    raining: false,
    headlines: [],
    arguments: [],
    player: { x: 0, z: 0, name: "阿凱" },
    mark: -1,
  }
}

function assert(cond: boolean, message: string) {
  if (!cond) throw new Error(message)
}

const home = place({ id: "home", name: "家", cat: "home", x: 0, z: 0, price: 0 })
const shop = place({ id: "shop", name: "舊衣店", cat: "shop", x: 4, z: 2, price: 120, till: 800 })
const mom = agent({
  id: "mom",
  name: "鄭雅筑",
  sex: "f",
  age: 31,
  bornMinute: -31 * DAYS_PER_YEAR * 1440,
  x: 0,
  z: 0,
})
const dad = agent({
  id: "dad",
  name: "許家豪",
  sex: "m",
  age: 29,
  bornMinute: -29 * DAYS_PER_YEAR * 1440,
  x: 0.4,
  z: 0.2,
})
mom.partnerId = dad.id
dad.partnerId = mom.id
mom.homeId = home.id
dad.homeId = home.id
const world = sim([mom, dad], [home, shop])
assert(startPregnancy(world, mom, dad), "同住的成年人應該可以懷孕")
assert(mom.pregnantUntil != null, "預產期要記在母親身上")
const due = mom.pregnantUntil ?? 0
world.minute = due
const before = world.agents.length
deliverDue(world)
assert(world.agents.length === before + 1, "生產要多一個居民")
const baby = world.agents[2]
assert(baby.id.startsWith("born-"), "孩子要有自己的 id")
assert(baby.parentIds.includes(mom.id) && baby.parentIds.includes(dad.id), "孩子要記得父母")
assert(mom.childIds.includes(baby.id) && dad.childIds.includes(baby.id), "父母要記得孩子")
assert(baby.age === 0 && baby.bornMinute === due, "孩子從零歲開始活")
const first = decide(baby, world)
assert(first.kind !== "work" && first.kind !== "deliver", `嬰兒不該去上班，得到 ${first.kind}`)
assert(baby.memory.some((m) => m.kind === "born"), "孩子要有自己的出生記憶")

world.minute = baby.bornMinute + 6 * DAYS_PER_YEAR * 1440 + 30
ensureCivic(world)
refreshAges(world)
assert(baby.age === 6 && baby.role === "學童", `六歲要去當學童，得到 ${baby.age} ${baby.role}`)
const schoolDay = decide(baby, world)
assert(schoolDay.kind === "study", `上課時間該去學校，得到 ${schoolDay.kind} ${schoolDay.label}`)

world.minute = baby.bornMinute + 18 * DAYS_PER_YEAR * 1440 + 30
baby.needs = { hunger: 0.1, fatigue: 0.1, social: 0.1, fun: 0.1, bladder: 0.1 }
refreshAges(world)
assert(baby.age === 18, "十八歲要成年")
assert(baby.role === "店員" || baby.role === "餐飲店員" || baby.role === "待業", `成年後要有自己的生計，得到 ${baby.role}`)
const grown = decide(baby, world)
assert(grown.kind === "work" || grown.kind === "wander" || grown.kind === "eat", `成年人要自己決定，得到 ${grown.kind}`)

const site = place({
  id: "site-test",
  name: "測試店面工程",
  cat: "site",
  x: 6,
  z: 0,
  price: 0,
  labor: 0,
  need: 2,
  project: "shop",
})
world.places.push(site)
const builder = agent({ id: "builder", name: "工班", sex: "m", jobPlaceId: site.id, shift: [8, 17], x: 6, z: 0 })
world.agents.push(builder)
noteShift(world, builder, site)
assert(!world.places.some((p) => p.id.startsWith("built-")), "做一次還不該落成")
noteShift(world, builder, site)
assert(site.shut, "工時做滿，工程要結束")
assert(
  world.places.some((p) => p.id.startsWith("built-") && p.cat === "shop"),
  "店面工程落成後要開新店",
)

const ids = new Set(world.agents.map((a) => a.id))
world.minute = 23 * 60
const dayBefore = dayOf(world.minute)
for (let i = 0; i < 4; i++) stepMinutes(world, 30)
assert(dayOf(world.minute) > dayBefore, "時間要跨過午夜，不會停在同一天")
for (const id of ids) assert(world.agents.some((a) => a.id === id), "過了一天，原來的人還在")
assert(world.headlines.some((line) => line.includes("新的一天")), "跨日要留下城裡自己在過的記錄")
assert(baby.lifeLog.some((line) => line.includes("成年") || line.includes("上學") || line.includes("出生")), "長大的記錄要留在這個人身上")

let conceived = mom.pregnantUntil != null
for (let day = 1; day <= 16 && !conceived; day++) {
  world.minute = day * 1440
  mom.pregnantUntil = null
  mom.conceiveAfter = 0
  rollDay(world)
  conceived = mom.pregnantUntil != null
}
assert(conceived, "住在一起的夫妻，過了好多個晚上，應該會自己懷孕")

console.log("北城生活測試通過")
