import { readFileSync } from "node:fs";
import { parseFnpHtml } from "./engine.mjs";

const UA = "Mozilla/5.0 (compatible; Fengce/1.0; +https://localhost)";

function channelNames() {
  const source = readFileSync(new URL("../src/data.ts", import.meta.url), "utf8");
  const names = new Map();
  for (const match of source.matchAll(/id: "([^"]+)",\s*name: "([^"]+)"/g)) {
    names.set(match[1], match[2]);
  }
  return names;
}

async function getText(url, timeoutMs) {
  const response = await fetch(url, {
    headers: { "user-agent": UA, accept: "text/html,application/json" },
    signal: AbortSignal.timeout(timeoutMs),
    redirect: "follow",
  });
  const text = await response.text();
  return { ok: response.ok, status: response.status, text };
}

async function fetchFnp() {
  const { ok, status, text } = await getText("https://esvc.fnp.gov.tw/transction/searchDetail", 20000);
  if (!ok) return { ok: false, items: [], message: `國產署頁面回應 ${status}，這一輪沒有寫入。` };
  const items = parseFnpHtml(text);
  if (items.length === 0) return { ok: false, items: [], message: "國產署頁面沒有解析出標售物件，舊資料先留著。" };
  return { ok: true, items, message: `寫入標售 ${items.length} 筆。` };
}

const networked = {
  fnp: fetchFnp,
};

const notes = {
  lvr: "實價登錄是成交行情，不是在售物件。這一輪不寫進物件冊。",
  sale591: "591 的出售清單由縣市逐頁寫入。",
  bot: "臺灣銀行這頁是查詢表，沒有一次給出整批物件，這一輪沒有寫入。",
  tfasc: "台灣金服的物件清單沒有整批公開檔，這一輪沒有寫入。",
  judicial: "司法院法拍沒有可下載的待拍整批檔，這一輪沒有寫入。",
};

export async function fetchAll() {
  const names = [...channelNames()];
  const settled = await Promise.all(
    names.map(async ([id, name]) => {
      if (!networked[id]) {
        return {
          report: {
            id,
            name,
            ok: false,
            count: 0,
            message: notes[id] ?? "這個櫃台沒有公開的整批物件檔。這一輪不把網頁上的推薦或廣告寫進冊。",
          },
          items: [],
        };
      }
      try {
        const result = await networked[id]();
        return {
          report: { id, name, ok: result.ok, count: result.items.length, message: result.message },
          items: result.items,
        };
      } catch (error) {
        const reason = error instanceof Error ? error.message : "未知錯誤";
        return {
          report: { id, name, ok: false, count: 0, message: `這一輪沒有寫入：${reason}` },
          items: [],
        };
      }
    }),
  );
  return {
    reports: settled.map((row) => row.report),
    incoming: settled.flatMap((row) => row.items),
  };
}
