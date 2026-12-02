import { agentById, placeById, whereHint, type Sim } from "./sim"
import type { Place, Player } from "./types"
import { dist } from "./types"
import { STORY } from "./population"

export interface Mission {
  id: string
  title: string
  status: "locked" | "active" | "done" | "failed"
  reward: number
  detail: string
  objective: string
  phase: string
  fail?: string
  targetId?: string
  stamp?: number
}

export interface Toast {
  text: string
  money?: number
}

export function initialMissions(): Mission[] {
  return [
    {
      id: "noodles",
      title: "一碗麵線",
      status: "active",
      reward: 220,
      detail: "林曉恩在西門町過她自己的晚上。先找到她，她會依現在的狀態決定要不要你幫忙。",
      objective: "找到林曉恩。她不會站在定點等你。",
      phase: "find",
    },
    {
      id: "message",
      title: "紅樓的人",
      status: "locked",
      reward: 180,
      detail: "陳子謙今天有自己的班跟自己的路。把話帶到他本人手上。",
      objective: "",
      phase: "find",
    },
    {
      id: "ice",
      title: "滷味的冰",
      status: "locked",
      reward: 260,
      detail: "老天祿的製冰機故障。高叔若還顧得了店，會請你跑一趟便利商店。",
      objective: "",
      phase: "find",
    },
    {
      id: "ride",
      title: "末班之前",
      status: "locked",
      reward: 300,
      detail: "周安安不一定想搭你的車。她累了或錢不夠的時候才會答應。",
      objective: "",
      phase: "find",
    },
    {
      id: "remember",
      title: "他們記得你",
      status: "locked",
      reward: 400,
      detail: "把今晚再跟林曉恩說一次。她記得的是真正發生過的事。",
      objective: "",
      phase: "find",
    },
    {
      id: "side",
      title: "街坊委託",
      status: "locked",
      reward: 160,
      detail: "",
      objective: "",
      phase: "idle",
    },
  ]
}

function mission(list: Mission[], id: string): Mission {
  const found = list.find((m) => m.id === id)
  if (!found) throw new Error(id)
  return found
}

function unlock(list: Mission[], id: string, objective: string) {
  const m = mission(list, id)
  if (m.status === "locked") {
    m.status = "active"
    m.objective = objective
  }
}

export function refreshObjectives(sim: Sim, list: Mission[]) {
  const noodles = mission(list, "noodles")
  const message = mission(list, "message")
  const ice = mission(list, "ice")
  const ride = mission(list, "ride")
  const remember = mission(list, "remember")
  const lin = agentById(sim, STORY.lin)
  const chen = agentById(sim, STORY.chen)
  const gao = agentById(sim, STORY.gao)
  const zhou = agentById(sim, STORY.zhou)

  if (noodles.status === "active") {
    if (noodles.phase === "find" && lin) noodles.objective = `找到林曉恩。她現在在${whereHint(sim, lin.id)}。`
    if (noodles.phase === "fetch" && lin) {
      noodles.objective = `到阿宗麵線買一碗（90 元），送到林曉恩手上。她現在在${whereHint(sim, lin.id)}。`
      if (lin.flags.abandoned === "noodles") {
        noodles.status = "failed"
        noodles.fail = "她餓到等不下去，自己去吃了。"
        noodles.objective = noodles.fail
        unlock(list, "message", "")
      }
    }
  }
  if (message.status === "active" && chen) {
    message.objective = `找到陳子謙，把林曉恩的話帶到。他現在在${whereHint(sim, chen.id)}。`
  }
  if (ice.status === "active") {
    if (ice.phase === "find" && gao) ice.objective = `去找高叔。他現在在${whereHint(sim, gao.id)}。`
    if (ice.phase === "fetch" && gao) {
      ice.objective = `到任何便利商店買冰（45 元），送回高叔身邊。他現在在${whereHint(sim, gao.id)}。`
      if (gao.flags.abandoned === "ice") {
        ice.status = "failed"
        ice.fail = "高叔自己去買冰了，他記得你沒趕上。"
        ice.objective = ice.fail
        unlock(list, "ride", "")
      }
    }
  }
  if (ride.status === "active" && zhou) {
    if (ride.phase === "find") ride.objective = `找到周安安，看她要不要搭你的車。她現在在${whereHint(sim, zhou.id)}。`
    if (ride.phase === "escort") {
      const home = placeById(sim, zhou.homeId)
      ride.objective = home
        ? `載周安安回${home.name}。她若被你撞到就會下車。`
        : "載周安安回家。"
      if (!zhou.flags.following && (zhou.relations.player ?? 0) < -10) {
        ride.status = "failed"
        ride.fail = "她下車了，不想再坐你的車。"
        ride.objective = ride.fail
      } else if (zhou.flags.following && home && dist(zhou, home) < 8 && dist(sim.player, zhou) < 7) {
        ride.status = "done"
        ride.objective = "她到家了。"
        zhou.flags.following = false
        zhou.goal = null
      }
    }
  }
  if (remember.status === "locked") {
    const resolved = [noodles, message, ice, ride].filter((m) => m.status === "done" || m.status === "failed").length
    if (resolved >= 2 && lin) {
      remember.status = "active"
      remember.objective = `再去找林曉恩。她現在在${whereHint(sim, lin.id)}。`
    }
  } else if (remember.status === "active" && lin) {
    remember.objective = `跟林曉恩談談今晚。她現在在${whereHint(sim, lin.id)}。`
  }

  const side = mission(list, "side")
  if (side.status === "active" && side.phase === "fetch" && side.targetId) {
    const agent = agentById(sim, side.targetId)
    if (agent) side.objective = `把吃的送到${agent.name}手上。人在${whereHint(sim, agent.id)}。`
    if (agent?.flags.abandoned === "side") {
      side.status = "failed"
      side.fail = `${agent.name}自己去吃了。`
      side.objective = side.fail
      side.phase = "idle"
    }
  }
}

export function buyAt(place: Place, player: Player): string {
  if (place.cat !== "food" && place.cat !== "convenience" && place.cat !== "shop") {
    return `${place.name}這裡沒有東西可以買。`
  }
  const cost = place.cat === "convenience" ? 45 : place.name.includes("阿宗") ? 90 : Math.max(40, Math.min(place.price, 160))
  if (player.money < cost) return "錢不夠。"
  player.money -= cost
  if (place.name.includes("阿宗")) player.carrying = { item: "noodles", label: "阿宗紅油麵線" }
  else if (place.cat === "convenience") player.carrying = { item: "ice", label: "便利商店的冰" }
  else player.carrying = { item: "snack", label: `${place.name}的食物` }
  return `花了 ${cost} 元，手上拿著${player.carrying.label}。`
}

export function applyChoice(sim: Sim, list: Mission[], player: Player, agentId: string, choice: string): Toast[] {
  const toasts: Toast[] = []
  const a = agentById(sim, agentId)
  if (!a) return toasts
  const pay = (m: Mission) => {
    if (m.status === "done") {
      player.money += m.reward
      toasts.push({ text: `完成「${m.title}」，拿到 ${m.reward} 元。`, money: m.reward })
    }
  }

  if (choice === "chat") {
    a.relations.player = (a.relations.player ?? 0) + 4
    a.needs.social = Math.max(0, a.needs.social - 0.12)
    a.memory.push({
      t: sim.minute,
      day: Math.floor(sim.minute / 1440),
      kind: "player",
      text: `${player.name}來跟我說話。`,
    })
    toasts.push({ text: `${a.name}記住你來過。` })
    return toasts
  }

  const noodles = mission(list, "noodles")
  if (choice === "accept-noodles" && noodles.status === "active") {
    noodles.phase = "fetch"
    a.flags.waitingMission = "noodles"
    a.flags.abandoned = null
    a.goal = null
    toasts.push({ text: "她答應等你，但肚子還是會叫。" })
  }
  if (choice === "skip-noodles" && noodles.status === "active") {
    noodles.status = "done"
    noodles.objective = "她已經吃過了，請你去找陳子謙。"
    pay(noodles)
    unlock(list, "message", "找到陳子謙，把話帶到。")
  }
  if (choice === "give-noodles" && player.carrying?.item === "noodles" && agentId === STORY.lin) {
    player.carrying = null
    a.needs.hunger = 0.12
    a.flags.waitingMission = null
    a.memory.push({
      t: sim.minute,
      day: Math.floor(sim.minute / 1440),
      kind: "player",
      text: `${player.name}送來一碗阿宗麵線，我吃了。`,
      placeId: a.favoritePlaceId ?? undefined,
    })
    noodles.status = "done"
    noodles.objective = "麵線送到了。"
    pay(noodles)
    unlock(list, "message", "找到陳子謙，告訴他林曉恩會晚一點。")
  }

  const message = mission(list, "message")
  if (choice === "pass-message" && agentId === STORY.chen && message.status === "active") {
    a.memory.push({
      t: sim.minute,
      day: Math.floor(sim.minute / 1440),
      kind: "player",
      text: `${player.name}轉達林曉恩的話：她會晚一點到紅樓。`,
    })
    a.relations.player = (a.relations.player ?? 0) + 8
    message.status = "done"
    message.objective = "話帶到了。"
    pay(message)
    unlock(list, "ice", "去找高叔。")
  }

  const ice = mission(list, "ice")
  if (choice === "accept-ice" && ice.status === "active") {
    ice.phase = "fetch"
    a.flags.waitingMission = "ice"
    a.flags.abandoned = null
    a.goal = null
    toasts.push({ text: "高叔先顧著攤子等你。等太久他會自己去。" })
  }
  if (choice === "skip-ice" && ice.status === "active") {
    ice.status = "failed"
    ice.fail = "他今天沒有顧店，這件事做不成。"
    ice.objective = ice.fail
    unlock(list, "ride", "去找周安安。")
  }
  if (choice === "give-ice" && player.carrying?.item === "ice" && agentId === STORY.gao) {
    player.carrying = null
    a.flags.waitingMission = null
    a.memory.push({
      t: sim.minute,
      day: Math.floor(sim.minute / 1440),
      kind: "player",
      text: `${player.name}送來冰塊，攤子才沒有停。`,
    })
    a.relations.player = (a.relations.player ?? 0) + 10
    ice.status = "done"
    ice.objective = "冰送到了。"
    pay(ice)
    unlock(list, "ride", "去找周安安。")
  }

  const ride = mission(list, "ride")
  if (choice === "offer-ride" && agentId === STORY.zhou && ride.status === "active") {
    a.flags.following = true
    a.flags.waitingMission = null
    a.goal = null
    ride.phase = "escort"
    a.memory.push({
      t: sim.minute,
      day: Math.floor(sim.minute / 1440),
      kind: "player",
      text: `我答應坐${player.name}的車回家。`,
    })
    toasts.push({ text: "周安安跟著你。騎上車，她會跟上。" })
  }

  const remember = mission(list, "remember")
  if (choice === "ending" && agentId === STORY.lin && remember.status === "active") {
    remember.status = "done"
    remember.objective = "她把今晚說給你聽。"
    pay(remember)
    toasts.push({ text: "這一晚留在他們的記憶裡，不會在明天清成同一條路線。" })
  }

  const side = mission(list, "side")
  if (choice === "accept-side") {
    side.phase = "fetch"
    a.flags.waitingMission = "side"
    a.flags.abandoned = null
    a.goal = null
    toasts.push({ text: `${a.name}會再等一會兒。` })
  }
  if (choice === "give-side" && player.carrying && agentId === side.targetId) {
    player.carrying = null
    a.flags.waitingMission = null
    a.needs.hunger = 0.16
    a.memory.push({
      t: sim.minute,
      day: Math.floor(sim.minute / 1440),
      kind: "player",
      text: `${player.name}把吃的送到我手上。`,
    })
    side.status = "done"
    side.objective = "送到了。"
    pay(side)
  }
  return toasts
}

export function considerSideJob(sim: Sim, list: Mission[]): string | null {
  const side = mission(list, "side")
  if (side.status === "active") return null
  if (side.stamp && sim.minute - side.stamp < 50) return null
  const noodles = mission(list, "noodles")
  const ice = mission(list, "ice")
  if (noodles.status === "active" && noodles.phase === "fetch") return null
  if (ice.status === "active" && ice.phase === "fetch") return null
  if (sim.minute < 18 * 60) return null
  const hungry = sim.agents.find(
    (a) =>
      !a.story &&
      a.age >= 18 &&
      a.role !== "警察" &&
      a.role !== "嬰兒" &&
      a.role !== "幼兒" &&
      a.role !== "學童" &&
      a.needs.hunger > 0.68 &&
      a.needs.hunger < 0.9 &&
      a.money > 90 &&
      !a.flags.waitingMission &&
      a.goal?.kind !== "eat" &&
      a.goal?.kind !== "sleep",
  )
  if (!hungry) return null
  const food = sim.places.find((p) => p.cat === "food" && p.name.length > 0 && p.name.length < 16)
  side.status = "active"
  side.phase = "find"
  side.title = "街坊委託"
  side.targetId = hungry.id
  side.stamp = sim.minute
  side.fail = undefined
  side.reward = 160
  side.detail = food ? `可以到${food.name}買一份，再送到${hungry.name}手上。` : `買一份吃的，送到${hungry.name}手上。`
  side.objective = `${hungry.name}餓了，人還在忙自己的事。人在${whereHint(sim, hungry.id)}。`
  return `${hungry.name}在找人幫忙買吃的。`
}

export function noteRideReward(list: Mission[], player: Player): Toast | null {
  const ride = mission(list, "ride")
  if (ride.status === "done" && ride.phase === "escort") {
    ride.phase = "paid"
    player.money += ride.reward
    return { text: `完成「${ride.title}」，拿到 ${ride.reward} 元。`, money: ride.reward }
  }
  return null
}
