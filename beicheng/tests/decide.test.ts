import { findPath, makeOpenNav } from "../src/nav.ts"
import { decide, stepMinutes, type Sim } from "../src/sim.ts"
import { DAYS_PER_YEAR, type Agent, type Place } from "../src/types.ts"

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
    sex: "m",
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

function sim(agents: Agent[], places: Place[], minute: number): Sim {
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
const noodles = place({ id: "azong", name: "阿宗麵線", cat: "food", x: 8, z: 0, price: 90 })
const rice = place({ id: "rice", name: "金峰魯肉飯", cat: "food", x: 12, z: 4, price: 90 })
const job = place({ id: "job", name: "誠品", cat: "shop", x: 6, z: 6, price: 0 })

const hungry = agent({
  id: "a",
  name: "測試",
  needs: { hunger: 0.86, fatigue: 0.2, social: 0.1, fun: 0.1, bladder: 0.1 },
  money: 500,
  homeId: "home",
})
const world = sim([hungry], [home, noodles, rice], 18 * 60)
const choice = decide(hungry, world)
assert(choice.kind === "eat" && choice.placeId !== "home", `有錢又餓應該外出吃，得到 ${choice.kind} ${choice.label}`)

const broke = agent({
  id: "b",
  name: "沒錢",
  needs: { hunger: 0.86, fatigue: 0.2, social: 0.1, fun: 0.1, bladder: 0.1 },
  money: 10,
  homeId: "home",
})
const brokeChoice = decide(broke, sim([broke], [home, noodles], 18 * 60))
assert(brokeChoice.kind === "eat" && brokeChoice.placeId === "home", `沒錢應該回家吃，得到 ${brokeChoice.label}`)

const tired = agent({
  id: "c",
  name: "想睡",
  needs: { hunger: 0.2, fatigue: 0.96, social: 0.1, fun: 0.1, bladder: 0.1 },
  traits: { night: 0.1, social: 0.2, patience: 0.5, foodie: 0.2 },
})
const sleepChoice = decide(tired, sim([tired], [home, noodles], 1 * 60 + 30))
assert(sleepChoice.kind === "sleep", `凌晨很累應該睡，得到 ${sleepChoice.kind}`)

const worker = agent({
  id: "d",
  name: "上班",
  role: "店員",
  jobPlaceId: "job",
  shift: [9, 18],
  needs: { hunger: 0.12, fatigue: 0.15, social: 0.1, fun: 0.1, bladder: 0.1 },
  money: 400,
})
const workChoice = decide(worker, sim([worker], [home, noodles, job], 10 * 60))
assert(workChoice.kind === "work", `班表內且不餓應該上班，得到 ${workChoice.kind} ${workChoice.label}`)

const hungryWorker = agent({
  id: "e",
  name: "餓的上班族",
  jobPlaceId: "job",
  shift: [9, 18],
  needs: { hunger: 0.9, fatigue: 0.2, social: 0.1, fun: 0.1, bladder: 0.1 },
  money: 400,
})
const leave = decide(hungryWorker, sim([hungryWorker], [home, noodles, job], 10 * 60))
assert(leave.kind === "eat", `很餓應該先去吃，而不是照表操課，得到 ${leave.kind}`)

const recent = agent({
  id: "f",
  name: "剛吃過",
  needs: { hunger: 0.84, fatigue: 0.2, social: 0.1, fun: 0.1, bladder: 0.1 },
  money: 500,
  favoritePlaceId: "azong",
  memory: [{ t: 17 * 60, day: 0, kind: "ate", text: "在阿宗麵線吃了東西。", placeId: "azong" }],
})
const avoid = decide(recent, sim([recent], [home, noodles, rice], 18 * 60))
assert(avoid.placeId !== "azong", `剛吃過阿宗不該立刻再選同一家，得到 ${avoid.label}`)

const cop = agent({
  id: "cop",
  name: "張巡佐",
  role: "警察",
  shift: [15, 25],
  needs: { hunger: 0.2, fatigue: 0.2, social: 0.1, fun: 0.1, bladder: 0.1 },
})
const beat = sim([cop], [home, job], 20 * 60)
beat.alert = 2
const chase = decide(cop, beat)
assert(chase.kind === "pursue", `被注意時警察應該過去看，得到 ${chase.kind}`)

const waiting = agent({
  id: "w",
  name: "在等",
  needs: { hunger: 0.3, fatigue: 0.2, social: 0.1, fun: 0.1, bladder: 0.1 },
  flags: { hurtUntil: 0, waitingMission: "noodles", abandoned: null, following: false, argued: [] },
})
assert(decide(waiting, sim([waiting], [home, noodles], 18 * 60)).kind === "wait", "還不餓的時候會等")
waiting.needs = { ...waiting.needs, hunger: 0.96 }
assert(decide(waiting, sim([waiting], [home, noodles], 18 * 60)).kind === "eat", "餓到受不了就不等了")

const again = decide(hungry, world)
assert(again.kind === choice.kind && again.placeId === choice.placeId && again.label === choice.label, "同樣狀態要得到同樣決定")

const traveler = agent({
  id: "day",
  name: "旅人",
  x: 2,
  z: 2,
  needs: { hunger: 0.92, fatigue: 0.1, social: 0.1, fun: 0.1, bladder: 0.05 },
  money: 400,
  homeId: "home",
})
const sleeper = agent({
  id: "night",
  name: "想睡的人",
  x: 2,
  z: 4,
  needs: { hunger: 0.1, fatigue: 0.98, social: 0.05, fun: 0.05, bladder: 0.05 },
  traits: { night: 0.05, social: 0.1, patience: 0.4, foodie: 0.2 },
  homeId: "home",
})
const lived = sim([traveler, sleeper], [home, noodles], 18 * 60)
for (let i = 0; i < 40; i++) stepMinutes(lived, 1)
const aText = traveler.memory.map((m) => m.text).join("|")
const bText = sleeper.memory.map((m) => m.text).join("|")
assert(aText !== bText, "兩個人過了四十分鐘，記憶不該一樣")
assert(traveler.memory.some((m) => m.kind === "ate"), "餓的人應該真的去吃")
assert(sleeper.needs.fatigue < 0.98, "想睡的人疲勞應該下降")
assert(!aText.includes("固定路線"), "模擬不使用固定路線腳本")

// 60 FPS 小步長（約 0.00417 遊戲分鐘/幀）下，NPC 應穩定前進不該原地前後抖動或卡死
{
  const smoothWalker = agent({
    id: "smooth-npc",
    name: "順行路人",
    x: 4,
    z: 4,
    needs: { hunger: 0.95, fatigue: 0.1, social: 0.1, fun: 0.1, bladder: 0.05 },
    money: 400,
    homeId: "home",
  })
  const farShop = place({ id: "far", name: "遠方麵店", cat: "food", x: 34, z: 18, price: 90 })
  const smoothSim = sim([smoothWalker], [home, farShop], 18 * 60)
  let prevX = smoothWalker.x
  let prevZ = smoothWalker.z
  let reversals = 0
  let prevDx = 0
  let prevDz = 0
  for (let frame = 0; frame < 360; frame++) {
    stepMinutes(smoothSim, 1 / 240)
    const dx = smoothWalker.x - prevX
    const dz = smoothWalker.z - prevZ
    if (Math.hypot(dx, dz) > 0.001 && Math.hypot(prevDx, prevDz) > 0.001) {
      if (dx * prevDx + dz * prevDz < 0) reversals++
    }
    if (Math.hypot(dx, dz) > 0.001) {
      prevDx = dx
      prevDz = dz
    }
    prevX = smoothWalker.x
    prevZ = smoothWalker.z
  }
  const distAfter = Math.hypot(smoothWalker.x - farShop.x, smoothWalker.z - farShop.z)
  assert(reversals === 0, `60 FPS 下 NPC 不該來回折返，實際折返次數=${reversals}`)
  assert(distAfter < 10, `60 FPS 跑 360 幀後應穩定接近目的地，目前距離=${distAfter.toFixed(2)}`)
}

// 尋路視線拉直（String-pulling）：繞過障礙後應以平滑任意連續角度行走，不鎖死在 4/8 向網格階梯
{
  const nav = makeOpenNav(30, 30, 2.6, 0, 0)
  // 中間放一小塊障礙牆
  for (let j = 8; j <= 12; j++) nav.blocked[j * nav.w + 10] = 1
  const path = findPath(nav, 6, 12, 58, 36)
  assert(path !== null && path.length <= 4, `視線拉直後轉折點應極精簡，得到 ${path?.length ?? 0} 個點`)
}

console.log("北城模擬測試通過")
