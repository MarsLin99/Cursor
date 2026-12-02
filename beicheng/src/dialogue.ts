import type { Mission } from "./missions"
import { STORY } from "./population"
import { agentById, placeById, type Sim } from "./sim"
import type { Agent, Player } from "./types"
import { ageText, hourOf, livedYears } from "./types"

export interface Choice {
  id: string
  label: string
}

export function mood(a: Agent): string {
  if ((a.relations.player ?? 0) < -12) return "記仇"
  if (a.flags.following) return "跟著你"
  if (a.flags.waitingMission) return "暫時在等"
  if (a.needs.hunger > 0.75) return "餓"
  if (a.needs.fatigue > 0.75) return "累"
  if (a.needs.fun > 0.72) return "無聊"
  if (a.needs.social > 0.72) return "想找人"
  return "還好"
}

export function spokenLine(a: Agent, sim: Sim): string {
  const age = livedYears(a.bornMinute, a.age, sim.minute)
  if (age < 1) return "呀……還不會說話。我會餓、會睏，也記得誰來抱過我。"
  if (age < 6) return a.goal?.label ? `我現在要${a.goal.label}。我有自己的事。` : "我要在家附近玩，不是跟著別人的路線走。"
  if (age < 18 && a.goal?.kind === "study") return "我在上學。放學以後的時間才是我自己的。"
  const rel = a.relations.player ?? 0
  const hurt = [...a.memory].reverse().find((m) => m.kind === "hurt")
  if (hurt && sim.minute - hurt.t < 180) return `你剛剛撞到我。我叫${a.name}，這筆我記著。`
  if (rel < -8) return "我對你沒啥好臉色。有事快說。"
  if (a.flags.waitingMission === "noodles") return "麵線買了沒？我可以再等一下，但胃不會配合。"
  if (a.flags.waitingMission === "ice") return "冰呢？攤上客人還在，我不能離開太久。"
  if (a.flags.waitingMission === "side") return "你要是願意幫我買，我就先不走。再拖我就自己去。"
  const goal = a.goal
  const place = goal?.placeId ? placeById(sim, goal.placeId) : undefined
  if (goal?.kind === "eat") return place ? `我現在只想去${place.name}。別在這時候找我聊天。` : "我要去找東西吃。"
  if (goal?.kind === "work") {
    if (place?.cat === "site") return `我在${place.name}做事。這座城是一天一天蓋起來的。`
    return place ? `我在${place.name}上班，今天的班是我自己排的，不是在原地循環。` : "我在上班。"
  }
  if (goal?.kind === "deliver") return "我在送單，下一家不一定是同一間。"
  if (goal?.kind === "care") return "小孩在叫我，我先顧孩子。"
  if (goal?.kind === "accompany") return "我跟著家裡的人，但肚子餓了我會自己吵。"
  if (goal?.kind === "sleep") return "我累了，準備回家睡。今天發生的事我還記得。"
  if (goal?.kind === "social" && goal.otherId) {
    const other = agentById(sim, goal.otherId)
    return other ? `我在跟${other.name}說話。` : "我在跟人說話。"
  }
  if (goal?.kind === "fun" && place) return `難得空下來，我要去${place.name}。`
  if (goal?.kind === "wander" && place) return `沒有特定行程，我走到${place.name}看看。`
  if (goal?.kind === "flee") return "我只想離開這裡。"
  const hour = hourOf(sim.minute)
  const hello = hour < 11 ? "早。" : hour < 18 ? "今天過得還可以。" : "晚上了。"
  const last = a.memory.at(-1)
  if (last && last.kind !== "wake") return `${hello}${last.text}`
  return `${hello}我自己有自己的事要做。`
}

function ateRecently(a: Agent, minute: number): boolean {
  return a.memory.some((m) => (m.kind === "ate" || (m.kind === "player" && m.text.includes("麵線"))) && minute - m.t < 100)
}

export function talkContent(
  sim: Sim,
  missions: Mission[],
  player: Player,
  a: Agent,
): { lines: string[]; choices: Choice[] } {
  const lines = [
    `${a.name}　${ageText(a.bornMinute, a.age, sim.minute)}　${a.role}`,
    spokenLine(a, sim),
    a.goal ? `此刻的決定：${a.goal.label}` : "此刻還沒決定下一件事。",
  ]
  if (a.pregnantUntil != null && a.pregnantUntil > sim.minute) {
    const days = Math.max(1, Math.ceil((a.pregnantUntil - sim.minute) / 1440))
    lines.push(`懷孕中，大約 ${days} 天後生產。生下來的孩子會是另一個居民。`)
  }
  const partner = a.partnerId ? sim.agents.find((item) => item.id === a.partnerId) : undefined
  if (partner) lines.push(`跟${partner.name}住在一起。`)
  if (a.childIds.length) {
    const kids = a.childIds
      .map((id) => sim.agents.find((item) => item.id === id)?.name)
      .filter(Boolean)
      .join("、")
    if (kids) lines.push(`孩子：${kids}。`)
  }
  if (a.lifeLog.length) lines.push(a.lifeLog.at(-1) ?? "")
  const known = a.memory.filter((m) => m.kind === "player" || m.kind === "hurt" || m.text.includes(player.name))
  if (known.length) lines.push(`關於你：${known.at(-1)?.text}`)

  const choices: Choice[] = []
  const noodles = missions.find((m) => m.id === "noodles")
  const message = missions.find((m) => m.id === "message")
  const ice = missions.find((m) => m.id === "ice")
  const ride = missions.find((m) => m.id === "ride")
  const remember = missions.find((m) => m.id === "remember")
  const side = missions.find((m) => m.id === "side")

  if (a.id === STORY.lin && noodles?.status === "active" && noodles.phase === "find") {
    if (a.needs.hunger > 0.42 && !ateRecently(a, sim.minute)) {
      lines.push("她餓著，但還在做自己的事。你可以提議幫她買麵線。")
      choices.push({ id: "accept-noodles", label: "我幫你去阿宗買麵線" })
    } else {
      lines.push("她這陣子吃過了，不想再等一碗麵。")
      choices.push({ id: "skip-noodles", label: "那我去找陳子謙" })
    }
  }
  if (a.id === STORY.lin && player.carrying?.item === "noodles" && noodles?.status === "active") {
    choices.push({ id: "give-noodles", label: "把麵線給她" })
  }
  if (a.id === STORY.chen && message?.status === "active") {
    lines.push("林曉恩說她會晚一點到紅樓。你要是見到我，跟我說一聲就好。")
    choices.push({ id: "pass-message", label: "把話帶到" })
  }
  if (a.id === STORY.gao && ice?.status === "active" && ice.phase === "find") {
    const working = a.goal?.kind === "work" || a.goal?.placeId === a.jobPlaceId || (a.memory.at(-1)?.kind === "work")
    if (working || a.role === "滷味老闆") {
      lines.push("製冰機壞了。你若願意去便利商店搬冰，我可以再顧一下攤子。")
      choices.push({ id: "accept-ice", label: "我去買冰" })
    }
    choices.push({ id: "skip-ice", label: "你今天就算了" })
  }
  if (a.id === STORY.gao && player.carrying?.item === "ice" && ice?.status === "active") {
    choices.push({ id: "give-ice", label: "把冰交給高叔" })
  }
  if (a.id === STORY.zhou && ride?.status === "active" && ride.phase === "find") {
    const willing = a.needs.fatigue > 0.38 || a.money < 220 || (a.relations.player ?? 0) >= 6
    if (willing) {
      lines.push("我有點累，錢也不多。你要載我回旅館的話，我可以跟。")
      choices.push({ id: "offer-ride", label: "上車，我載你回去" })
    } else {
      lines.push("我還想再晃一下，現在不想回去。晚一點再問我。")
    }
  }
  if (a.id === STORY.lin && remember?.status === "active") {
    const bits = a.memory.filter((m) => m.kind !== "wake").slice(-4).map((m) => m.text)
    lines.push(`她記得的今晚：${bits.join("") || "還沒發生太多事。"}`)
    choices.push({ id: "ending", label: "坐下，聽她說今晚" })
  }
  if (side?.status === "active" && side.targetId === a.id && side.phase === "find") {
    choices.push({ id: "accept-side", label: "我幫你買吃的" })
  }
  if (side?.status === "active" && side.targetId === a.id && player.carrying && side.phase === "fetch") {
    choices.push({ id: "give-side", label: `把${player.carrying.label}給${a.name}` })
  }

  choices.push({ id: "chat", label: "閒聊幾句" })
  choices.push({ id: "close", label: "離開" })
  return { lines, choices }
}

export function memoryLines(a: Agent): string[] {
  return a.memory.slice(-6).map((m) => m.text)
}
