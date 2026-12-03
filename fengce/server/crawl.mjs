import { absorb, finishCity } from "./engine.mjs";
import { cities } from "./regions.mjs";
import { fetchSalePage, fetchSaleToken } from "./sale591.mjs";

const PAGE = 30;

export function createCrawl({ getListings, setListings, save, sleep }) {
  const progress = {
    running: false,
    city: "",
    written: 0,
    sourceTotal: 0,
    done: [],
    totals: {},
    message: "還沒開始向 591 要清單。",
  };
  const resume = new Map();
  const seen = new Map();
  const failed = new Set();
  let priority = "";
  let running = false;
  let pending = [];

  function requestCity(name) {
    if (!name || progress.done.includes(name)) return;
    priority = name;
  }

  function snapshot() {
    return {
      running: progress.running,
      city: progress.city,
      written: progress.written,
      sourceTotal: progress.sourceTotal,
      done: [...progress.done],
      totals: { ...progress.totals },
      message: progress.message,
    };
  }

  async function start() {
    if (running) return snapshot();
    running = true;
    progress.running = true;
    progress.message = "正在向 591 要各縣市的出售清單。";
    pending = cities.filter((city) => !progress.done.includes(city.name));
    let token = "";
    try {
      token = await fetchSaleToken();
    } catch (error) {
      progress.running = false;
      progress.message = error instanceof Error ? error.message : "591 沒有回應";
      running = false;
      return snapshot();
    }

    while (pending.length) {
      const city = takeNext();
      try {
        const result = await crawlCity(city, token);
        if (result === "done") {
          progress.done.push(city.name);
          resume.delete(city.name);
          seen.delete(city.name);
          await save();
        }
      } catch (error) {
        const reason = error instanceof Error ? error.message : "未知錯誤";
        progress.message = `${city.name}這一段沒寫完：${reason}。已經寫入的先留著。`;
        if (failed.has(city.name)) {
          pending = pending.filter((item) => item.name !== city.name);
        } else {
          failed.add(city.name);
          pending.push(city);
        }
      }
    }

    progress.running = false;
    progress.city = "";
    progress.message = progress.done.length
      ? `寫入完成。${progress.done.length} 個縣市已對過 591 清單。`
      : progress.message;
    running = false;
    return snapshot();
  }

  function takeNext() {
    if (priority) {
      const found = pending.find((city) => city.name === priority);
      if (found) {
        priority = "";
        pending = pending.filter((city) => city.name !== found.name);
        return found;
      }
      priority = "";
    }
    return pending.shift();
  }

  async function crawlCity(city, token) {
    progress.city = city.name;
    let firstRow = resume.get(city.name) ?? 0;
    const seenIds = seen.get(city.name) ?? new Set();
    let total = progress.totals[city.name] ?? 0;

    while (true) {
      if (priority && priority !== city.name && pending.some((item) => item.name === priority)) {
        resume.set(city.name, firstRow);
        seen.set(city.name, seenIds);
        pending.push(city);
        return "paused";
      }
      const page = await fetchSalePage(city.id, firstRow, token);
      total = page.total || total;
      progress.totals[city.name] = total;
      progress.sourceTotal = total;
      if (page.items.length === 0 && firstRow < total) {
        throw new Error("591 這一頁是空的");
      }
      const absorbed = absorb(getListings(), page.items, new Date().toISOString());
      setListings(absorbed.listings);
      for (const id of absorbed.seen) seenIds.add(id);
      progress.written = countCity(city.name);
      progress.message = `${city.name}寫入中：已收 ${progress.written} 筆，591 上約 ${total.toLocaleString("zh-Hant-TW")} 筆。`;
      if (page.items.length === 0 || firstRow + PAGE >= total) break;
      firstRow += PAGE;
      if (firstRow % (PAGE * 5) === 0) await save();
      await sleep(120);
    }

    setListings(finishCity(getListings(), "sale591", city.name, seenIds));
    progress.written = countCity(city.name);
    progress.message = `${city.name}寫完，共 ${progress.written} 筆。`;
    return "done";
  }

  function countCity(name) {
    return getListings().filter(
      (item) => item.city === name && item.sources.some((source) => source.id === "sale591"),
    ).length;
  }

  return { start, requestCity, snapshot };
}
