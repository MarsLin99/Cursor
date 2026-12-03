import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchAll } from "./fetch.mjs";
import { formatTaipei, mergeCatalog, nextMidnightTaipei } from "./engine.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const storePath = join(root, "../store/catalog.json");
const port = Number(process.env.PORT ?? 5180);

let state = {
  updatedAt: null,
  listings: [],
  reports: [],
  running: false,
  error: "",
};
let timer = null;

async function load() {
  try {
    const text = await readFile(storePath, "utf8");
    const saved = JSON.parse(text);
    state = { ...state, ...saved, running: false };
  } catch {
    state.listings = [];
  }
}

async function save() {
  await mkdir(dirname(storePath), { recursive: true });
  const temp = `${storePath}.tmp`;
  const { running, ...rest } = state;
  await writeFile(temp, JSON.stringify({ ...rest, running: false }));
  await rename(temp, storePath);
}

export async function runSync() {
  if (state.running) return state;
  state.running = true;
  state.error = "";
  try {
    const { reports, incoming } = await fetchAll();
    const updatedAt = new Date().toISOString();
    state.listings = mergeCatalog(state.listings, incoming, reports, updatedAt);
    state.reports = reports;
    state.updatedAt = updatedAt;
    await save();
  } catch (error) {
    state.error = error instanceof Error ? error.message : "更新失敗";
  } finally {
    state.running = false;
  }
  schedule();
  return publicState();
}

function schedule() {
  if (timer) clearTimeout(timer);
  const next = nextMidnightTaipei();
  const wait = Math.max(1000, next.getTime() - Date.now());
  timer = setTimeout(() => {
    void runSync();
  }, wait);
  timer.unref?.();
}

function publicState(extra = {}) {
  const next = nextMidnightTaipei();
  return {
    updatedAt: state.updatedAt,
    updatedLabel: state.updatedAt ? formatTaipei(state.updatedAt) : "尚未更新",
    nextLabel: formatTaipei(next),
    running: state.running,
    error: state.error,
    reports: state.reports,
    total: state.listings.length,
    counts: {
      new: state.listings.filter((item) => item.change === "new").length,
      price: state.listings.filter((item) => item.change === "price").length,
      other: state.listings.filter((item) => item.change === "other").length,
    },
    ...extra,
  };
}

function listQuery(url) {
  const change = url.searchParams.get("change") ?? "all";
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);
  const pageSize = 20;
  let rows = state.listings;
  if (change === "new" || change === "price" || change === "other") {
    rows = rows.filter((item) => item.change === change);
  }
  if (q) {
    rows = rows.filter((item) =>
      [item.title, item.address, item.city, item.district, item.zone, item.caseNo, item.trade, item.diffNote, item.sources.map((source) => source.name).join(" ")]
        .join("\n")
        .toLowerCase()
        .includes(q),
    );
  }
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const start = (Math.min(page, pages) - 1) * pageSize;
  return publicState({
    items: rows.slice(start, start + pageSize),
    page: Math.min(page, pages),
    pages,
    matched: total,
  });
}

function send(response, status, body) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(payload);
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  if (request.method === "GET" && url.pathname === "/api/listings") {
    send(response, 200, listQuery(url));
    return;
  }
  if (request.method === "GET" && url.pathname.startsWith("/api/listings/")) {
    const id = decodeURIComponent(url.pathname.slice("/api/listings/".length));
    const item = state.listings.find((row) => row.id === id) ?? null;
    send(response, item ? 200 : 404, item ?? { error: "找不到這筆物件" });
    return;
  }
  if (request.method === "POST" && url.pathname === "/api/sync") {
    if (state.running) {
      send(response, 409, publicState());
      return;
    }
    const result = await runSync();
    send(response, 200, result);
    return;
  }
  send(response, 404, { error: "找不到" });
});

await load();
schedule();
if (!state.updatedAt) void runSync();

server.listen(port, "127.0.0.1", () => {
  console.log(`厝冊物件服務 http://127.0.0.1:${port}`);
});
