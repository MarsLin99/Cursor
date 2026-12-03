import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createCrawl } from "./crawl.mjs";
import { fetchAll } from "./fetch.mjs";
import { formatTaipei, matchesFilters, mergeCatalog, nextMidnightTaipei, presentListing, sortListings } from "./engine.mjs";
import { cities, cityByName } from "./regions.mjs";
import { fetchSalePhotos, fetchSaleToken, mergePhotos, saleHouseId } from "./sale591.mjs";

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
let saveTimer = null;
let saleToken = "";
const photoJobs = new Map();

const crawl = createCrawl({
  getListings: () => state.listings,
  setListings: (listings) => {
    state.listings = listings;
  },
  save,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
});

async function load() {
  try {
    const text = await readFile(storePath, "utf8");
    const saved = JSON.parse(text);
    state = { ...state, ...saved, running: false };
  } catch {
    state.listings = [];
  }
}

function saveSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    save().catch(() => {});
  }, 1500);
}

async function save() {
  await mkdir(dirname(storePath), { recursive: true });
  const temp = `${storePath}.tmp`;
  await writeFile(temp, JSON.stringify({ ...state, running: false }));
  await rename(temp, storePath);
}

export async function runSync() {
  if (state.running) return publicState();
  state.running = true;
  state.error = "";
  try {
    const { reports, incoming } = await fetchAll();
    const updatedAt = new Date().toISOString();
    state.listings = mergeCatalog(state.listings, incoming, reports, updatedAt);
    state.reports = reports;
    state.updatedAt = updatedAt;
    await save();
    void crawl.start().finally(async () => {
      state.running = false;
      state.updatedAt = new Date().toISOString();
      await save().catch(() => {});
      schedule();
    });
  } catch (error) {
    state.running = false;
    state.error = error instanceof Error ? error.message : "更新失敗";
  }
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
  const progress = crawl.snapshot();
  return {
    updatedAt: state.updatedAt,
    updatedLabel: state.updatedAt ? formatTaipei(state.updatedAt) : "尚未更新",
    nextLabel: formatTaipei(next),
    running: state.running || progress.running,
    error: state.error,
    reports: state.reports,
    progress,
    total: state.listings.length,
    ...extra,
  };
}

function listQuery(url) {
  const city = (url.searchParams.get("city") ?? "").replace(/臺/g, "台");
  const district = (url.searchParams.get("district") ?? "").replace(/臺/g, "台");
  const change = url.searchParams.get("change") ?? "all";
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);
  const pageSize = 20;
  const criteria = readCriteria(url);
  const sort = url.searchParams.get("sort") || "new";
  const idParam = url.searchParams.get("ids");
  if (!idParam && city) crawl.requestCity(city);

  let rows = state.listings;
  if (idParam) {
    const wanted = new Set(idParam.split(",").map((part) => part.trim()).filter(Boolean));
    rows = rows.filter((item) => wanted.has(item.id));
  } else {
    if (city) rows = rows.filter((item) => item.city === city);
    if (district) rows = rows.filter((item) => item.district === district);
  }
  rows = rows.filter((item) => matchesFilters(item, criteria));
  const counts = {
    new: rows.filter((item) => item.change === "new").length,
    price: rows.filter((item) => item.change === "price").length,
    other: rows.filter((item) => item.change === "other").length,
  };
  if (change === "new" || change === "price" || change === "other") {
    rows = rows.filter((item) => item.change === change);
  }
  if (q) {
    rows = rows.filter((item) =>
      [item.title, item.address, item.city, item.district, item.zone, item.layout, item.caseNo, item.trade, item.community, ...(item.tags ?? [])]
        .join("\n")
        .toLowerCase()
        .includes(q),
    );
  }
  rows = sortListings(rows, sort);

  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const start = (Math.min(page, pages) - 1) * pageSize;
  const progress = crawl.snapshot();
  const storedByCity = new Map();
  const storedByDistrict = new Map();
  for (const item of state.listings) {
    storedByCity.set(item.city, (storedByCity.get(item.city) ?? 0) + 1);
    if (city && item.city === city) {
      storedByDistrict.set(item.district, (storedByDistrict.get(item.district) ?? 0) + 1);
    }
  }
  const areas = cities.map((entry) => ({
    name: entry.name,
    stored: storedByCity.get(entry.name) ?? 0,
    sourceTotal: progress.totals[entry.name] ?? null,
    done: progress.done.includes(entry.name),
  }));
  const known = cityByName(city);
  const districtNames = known ? known.districts : [];
  const districts = districtNames.map((name) => ({
    name,
    stored: storedByDistrict.get(name) ?? 0,
  }));

  return publicState({
    items: rows.slice(start, start + pageSize).map(presentListing),
    page: Math.min(page, pages),
    pages,
    matched: total,
    city,
    district,
    counts,
    areas,
    districts,
  });
}

function readCriteria(url) {
  const list = (key) =>
    (url.searchParams.get(key) ?? "")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
  return {
    priceMin: numberParam(url, "priceMin"),
    priceMax: numberParam(url, "priceMax"),
    ageMin: numberParam(url, "ageMin"),
    ageMax: numberParam(url, "ageMax"),
    yearMin: numberParam(url, "yearMin"),
    yearMax: numberParam(url, "yearMax"),
    pingMin: numberParam(url, "pingMin"),
    pingMax: numberParam(url, "pingMax"),
    mainMin: numberParam(url, "mainMin"),
    mainMax: numberParam(url, "mainMax"),
    landMin: numberParam(url, "landMin"),
    landMax: numberParam(url, "landMax"),
    floorMin: numberParam(url, "floorMin"),
    floorMax: numberParam(url, "floorMax"),
    unitMin: numberParam(url, "unitMin"),
    unitMax: numberParam(url, "unitMax"),
    rooms: list("rooms"),
    kinds: list("kinds"),
    shapes: list("shapes"),
    parking: url.searchParams.get("parking") === "1",
  };
}

function numberParam(url, key) {
  const raw = (url.searchParams.get(key) ?? "").trim();
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

async function loadPhotos(id) {
  const item = state.listings.find((row) => row.id === id);
  if (!item) return null;
  const houseId = saleHouseId(item.caseNo);
  if (!houseId) return { photos: item.photos ?? [], cover: item.cover ?? "" };
  if ((item.photos?.length ?? 0) > 1) return { photos: item.photos, cover: item.cover ?? item.photos[0] };
  if (!photoJobs.has(houseId)) {
    photoJobs.set(houseId, pullPhotos(item, houseId).finally(() => photoJobs.delete(houseId)));
  }
  try {
    await photoJobs.get(houseId);
  } catch {
    return { photos: item.photos ?? [], cover: item.cover ?? "" };
  }
  return { photos: item.photos ?? [], cover: item.cover ?? item.photos?.[0] ?? "" };
}

async function pullPhotos(item, houseId) {
  if (!saleToken) saleToken = await fetchSaleToken();
  let album;
  try {
    album = await fetchSalePhotos(houseId, saleToken);
  } catch {
    saleToken = "";
    saleToken = await fetchSaleToken();
    album = await fetchSalePhotos(houseId, saleToken);
  }
  item.photos = mergePhotos(item.photos, album.photos);
  item.photoCount = Math.max(Number(item.photoCount) || 0, item.photos.length);
  if (!item.cover && album.cover) item.cover = album.cover;
  saveSoon();
}

function send(response, status, body) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(body));
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  if (request.method === "GET" && url.pathname === "/api/listings") {
    send(response, 200, listQuery(url));
    return;
  }
  if (request.method === "GET" && url.pathname.startsWith("/api/listings/") && url.pathname.endsWith("/photos")) {
    const id = decodeURIComponent(url.pathname.slice("/api/listings/".length, -"/photos".length));
    const photos = await loadPhotos(id);
    send(response, photos ? 200 : 404, photos ?? { error: "找不到這筆物件" });
    return;
  }
  if (request.method === "GET" && url.pathname.startsWith("/api/listings/")) {
    const id = decodeURIComponent(url.pathname.slice("/api/listings/".length));
    const item = state.listings.find((row) => row.id === id) ?? null;
    send(response, item ? 200 : 404, item ? presentListing(item) : { error: "找不到這筆物件" });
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
void runSync();

server.listen(port, "127.0.0.1", () => {
  console.log(`厝冊物件服務 http://127.0.0.1:${port}`);
});
