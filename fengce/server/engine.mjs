import { mergePhotos } from "./sale591.mjs";

export function formatTwd(value) {
  if (value == null || Number.isNaN(value)) return "未填";
  return `${Math.round(value).toLocaleString("zh-Hant-TW")} 元`;
}

export function formatTaipei(input) {
  const date = input instanceof Date ? input : new Date(input);
  const taipei = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${taipei.getUTCFullYear()}年${taipei.getUTCMonth() + 1}月${taipei.getUTCDate()}日 ${pad(taipei.getUTCHours())}:${pad(taipei.getUTCMinutes())}（台北時間）`;
}

export function nextMidnightTaipei(from = new Date()) {
  const taipei = new Date(from.getTime() + 8 * 60 * 60 * 1000);
  let next = Date.UTC(
    taipei.getUTCFullYear(),
    taipei.getUTCMonth(),
    taipei.getUTCDate() + 1,
  ) - 8 * 60 * 60 * 1000;
  if (next - from.getTime() < 1000) next += 24 * 60 * 60 * 1000;
  return new Date(next);
}

export function normalizeText(value) {
  return String(value ?? "")
    .replace(/臺/g, "台")
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, "")
    .toLowerCase();
}

export function fingerprint(item) {
  const lot = item.caseNo || item.areaText || "";
  return `${item.trade}|${normalizeText(item.address)}|${normalizeText(lot)}`;
}

function score(item) {
  return [item.address, item.price, item.areaText, item.zone, item.saleDate, item.caseNo]
    .filter((value) => value != null && String(value).trim() !== "")
    .length;
}

function samePrice(a, b) {
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  return Math.round(a) === Math.round(b);
}

const compared = [
  ["price", "總價", formatTwd],
  ["saleDate", "開標或基準日", (value) => value || "未填"],
  ["areaText", "面積", (value) => value || "未填"],
  ["layout", "格局", (value) => value || "未填"],
  ["age", "屋齡", (value) => (value == null || value === "" ? "未填" : `${value}年`)],
  ["ping", "坪數", (value) => (value == null || value === "" ? "未填" : `${value}坪`)],
  ["zone", "使用分區", (value) => value || "未填"],
  ["share", "持分", (value) => value || "未填"],
  ["address", "標示", (value) => value || "未填"],
];

const fillOnly = new Set(["age", "ping", "mainPing", "landPing", "buildYear", "rooms", "zone"]);

export function collapseGroup(group) {
  const ranked = [...group].sort((a, b) => score(b) - score(a));
  const kept = ranked[0];
  const sources = [];
  for (const item of group) {
    if (!sources.some((source) => source.id === item.sourceId)) {
      sources.push({ id: item.sourceId, name: item.sourceName });
    }
  }
  let dupNote = "";
  if (group.length > 1) {
    const prices = group.map((item) => `${item.sourceName} ${formatTwd(item.price)}`);
    dupNote = `同一物件這一輪出現 ${group.length} 筆，重複的已刪除。各筆總價：${prices.join("、")}。留下欄位較完整的一筆（${kept.sourceName}）。`;
  }
  return {
    draft: {
      ...kept,
      sources,
    },
    dupNote,
  };
}

function stamp(prior, draft, dupNote, updatedAt) {
  const diffs = prior ? fieldDiffs(prior, draft) : [];
  const priceChanged = diffs.some((diff) => diff.label === "總價");
  let change = "new";
  if (prior && priceChanged) change = "price";
  else if (prior && diffs.length > 0) change = "other";
  else if (prior) change = "same";

  const photos = mergePhotos(prior?.photos, draft.photos);
  const sentences = [];
  if (!prior) sentences.push("這一輪第一次寫入。");
  if (dupNote) sentences.push(dupNote);
  if (diffs.length > 0) {
    sentences.push(diffs.map((diff) => `${diff.label}由 ${diff.before} 改為 ${diff.after}`).join("。") + "。");
    sentences.push("舊的整筆不保留，畫面上是這一輪的資料。");
  }
  return {
    id: fingerprint(draft),
    title: draft.title || draft.address,
    trade: draft.trade,
    address: draft.address,
    city: draft.city,
    district: draft.district,
    areaSqm: draft.areaSqm,
    areaText: draft.areaText,
    share: draft.share,
    layout: draft.layout || "",
    floor: draft.floor || "",
    zone: draft.zone,
    age: draft.age ?? null,
    buildYear: draft.buildYear ?? null,
    ping: draft.ping ?? null,
    mainPing: draft.mainPing ?? null,
    landPing: draft.landPing ?? null,
    rooms: draft.rooms ?? null,
    floorFrom: draft.floorFrom ?? null,
    floorTo: draft.floorTo ?? null,
    shape: draft.shape || "",
    kind: draft.kind || "",
    parking: Boolean(draft.parking),
    landUse: draft.landUse || "",
    cover: draft.cover || prior?.cover || "",
    photos,
    photoCount: Math.max(Number(draft.photoCount) || 0, prior?.photoCount || 0, photos.length),
    unitWan: draft.unitWan > 0 ? draft.unitWan : prior?.unitWan ?? null,
    community: draft.community || prior?.community || "",
    ageText: draft.ageText || prior?.ageText || "",
    tags: Array.isArray(draft.tags) && draft.tags.length ? draft.tags : prior?.tags ?? [],
    price: draft.price,
    saleDate: draft.saleDate,
    caseNo: draft.caseNo,
    postedAt: draft.postedAt || 0,
    sources: draft.sources,
    change,
    diffs: prior ? diffs : [],
    diffNote: sentences.join(""),
    updatedAt,
  };
}

function fieldDiffs(previous, next) {
  const diffs = [];
  for (const [key, label, format] of compared) {
    const before = previous[key];
    const after = next[key];
    if (fillOnly.has(key) && (before == null || before === "")) continue;
    const same = key === "price" ? samePrice(before, after) : String(before ?? "") === String(after ?? "");
    if (!same) diffs.push({ label, before: format(before), after: format(after) });
  }
  return diffs;
}

export function mergeCatalog(previous, incoming, reports, updatedAt) {
  const succeeded = new Set(reports.filter((report) => report.ok).map((report) => report.id));
  const groups = new Map();
  for (const item of incoming) {
    const key = fingerprint(item);
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }

  const previousById = new Map(previous.map((item) => [item.id, item]));
  const listings = [];

  for (const [, group] of groups) {
    const { draft, dupNote } = collapseGroup(group);
    listings.push(stamp(previousById.get(fingerprint(draft)), draft, dupNote, updatedAt));
  }

  for (const item of previous) {
    if (groups.has(item.id)) continue;
    const sourceIds = item.sources.map((source) => source.id);
    const allSucceeded = sourceIds.every((id) => succeeded.has(id));
    if (!allSucceeded) listings.push(item);
  }

  listings.sort((a, b) => a.address.localeCompare(b.address, "zh-Hant"));
  return listings;
}

export function unitPrice(item) {
  const given = Number(item?.unitWan);
  if (given > 0) return given;
  if (item?.price > 0 && item?.ping > 0) return Math.round((item.price / 10000 / item.ping) * 100) / 100;
  return null;
}

export function presentListing(item) {
  return {
    ...item,
    unitWan: unitPrice(item),
    ageText: item.ageText || (item.age == null ? "" : item.age === 0 ? "未滿1年" : `${item.age}年`),
    community: item.community || "",
    tags: Array.isArray(item.tags) ? item.tags : [],
  };
}

export function sortListings(rows, sort) {
  const tie = (a, b) => String(a.address || "").localeCompare(String(b.address || ""), "zh-Hant");
  const order = {
    new: (a, b) => (b.postedAt || 0) - (a.postedAt || 0) || tie(a, b),
    "price-asc": (a, b) => numAsc(a.price, b.price) || tie(a, b),
    "price-desc": (a, b) => numDesc(a.price, b.price) || tie(a, b),
    "unit-asc": (a, b) => numAsc(unitPrice(a), unitPrice(b)) || tie(a, b),
    "unit-desc": (a, b) => numDesc(unitPrice(a), unitPrice(b)) || tie(a, b),
    "ping-asc": (a, b) => numAsc(a.ping, b.ping) || tie(a, b),
    "ping-desc": (a, b) => numDesc(a.ping, b.ping) || tie(a, b),
    "age-asc": (a, b) => numAsc(a.age, b.age) || tie(a, b),
    "age-desc": (a, b) => numDesc(a.age, b.age) || tie(a, b),
  };
  return [...rows].sort(order[sort] || order.new);
}

function numAsc(a, b) {
  const missing = (value) => value == null || Number.isNaN(Number(value));
  if (missing(a) && missing(b)) return 0;
  if (missing(a)) return 1;
  if (missing(b)) return -1;
  return Number(a) - Number(b);
}

function numDesc(a, b) {
  return numAsc(b, a);
}

export function matchesFilters(item, filters = {}) {
  if (!within(item.price, wanToTwd(filters.priceMin), wanToTwd(filters.priceMax))) return false;
  if (!within(unitPrice(item), filters.unitMin, filters.unitMax)) return false;
  if (!within(item.age, filters.ageMin, filters.ageMax)) return false;
  if (!within(item.buildYear, toRoc(filters.yearMin), toRoc(filters.yearMax))) return false;
  if (!within(item.ping, filters.pingMin, filters.pingMax)) return false;
  if (!within(item.mainPing, filters.mainMin, filters.mainMax)) return false;
  if (!within(item.landPing, filters.landMin, filters.landMax)) return false;
  if (!floorsOverlap(item, filters.floorMin, filters.floorMax)) return false;
  if (!roomsOk(item.rooms, filters.rooms)) return false;
  if (!oneOf(item.kind, filters.kinds)) return false;
  if (!oneOf(item.shape, filters.shapes)) return false;
  if (filters.parking && !item.parking) return false;
  return true;
}

function within(value, min, max) {
  if (min == null && max == null) return true;
  if (value == null || Number.isNaN(Number(value))) return false;
  if (min != null && value < min) return false;
  if (max != null && value > max) return false;
  return true;
}

function wanToTwd(value) {
  return value == null ? null : value * 10000;
}

function toRoc(value) {
  if (value == null) return null;
  return value >= 1912 ? value - 1911 : value;
}

function floorsOverlap(item, min, max) {
  if (min == null && max == null) return true;
  if (item.floorFrom == null || item.floorTo == null) return false;
  const lo = min ?? Number.NEGATIVE_INFINITY;
  const hi = max ?? Number.POSITIVE_INFINITY;
  return item.floorTo >= lo && item.floorFrom <= hi;
}

function roomsOk(rooms, selected) {
  if (!selected || selected.length === 0) return true;
  if (rooms == null) return false;
  return selected.some((choice) => (choice === "4+" ? rooms >= 4 : rooms === Number(choice)));
}

function oneOf(value, selected) {
  if (!selected || selected.length === 0) return true;
  return selected.includes(value);
}

export function absorb(previous, incoming, updatedAt) {
  const byId = new Map(previous.map((item) => [item.id, item]));
  const groups = new Map();
  for (const item of incoming) {
    const key = fingerprint(item);
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }
  const seen = [];
  for (const [id, group] of groups) {
    const { draft, dupNote } = collapseGroup(group);
    byId.set(id, stamp(byId.get(id), draft, dupNote, updatedAt));
    seen.push(id);
  }
  return { listings: [...byId.values()], seen };
}

export function finishCity(listings, sourceId, city, seenIds) {
  const seen = new Set(seenIds);
  return listings.filter((item) => {
    const fromSource = item.sources.some((source) => source.id === sourceId);
    if (!fromSource || item.city !== city) return true;
    return seen.has(item.id);
  });
}

export function parseCity(address) {
  const text = address.replace(/臺/g, "台");
  const cities = [
    "台北市", "新北市", "桃園市", "台中市", "台南市", "高雄市", "基隆市", "新竹市", "嘉義市",
    "新竹縣", "苗栗縣", "彰化縣", "南投縣", "雲林縣", "嘉義縣", "屏東縣", "宜蘭縣", "花蓮縣",
    "台東縣", "澎湖縣", "金門縣", "連江縣",
  ];
  const city = cities.find((name) => text.startsWith(name)) ?? "";
  const rest = city ? text.slice(city.length) : text;
  const district = rest.match(/^(.{1,4}?(?:區|鄉|鎮|市))/)?.[1] ?? "";
  return { city, district };
}

export function cleanHtml(value) {
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseFnpHtml(html) {
  const blocks = html.split('class="message-flex"').slice(1);
  const items = [];
  for (const block of blocks) {
    const addressParts = textsAfter(block, "不動產標示");
    const address = addressParts.join("、");
    if (!address) continue;
    const year = textsAfter(block, "年度")[0] ?? "";
    const batch = textsAfter(block, "批號")[0] ?? "";
    const lot = textsAfter(block, "標號")[0] ?? "";
    const areaText = textsAfter(block, "面積").join("、");
    const zone = textsAfter(block, "使用分區")[0] ?? "";
    const priceText = textsAfter(block, "原列標底價")[0] ?? "";
    const saleDate = textsAfter(block, "開標日期")[0] ?? "";
    const sqmMatch = areaText.replace(/,/g, "").match(/[\d.]+/);
    const priceMatch = priceText.replace(/,/g, "").match(/\d+/);
    const { city, district } = parseCity(address);
    const share = areaText.match(/持分[^)）]*/)?.[0] ?? "";
    items.push({
      sourceId: "fnp",
      sourceName: "財政部國有財產署標售",
      caseNo: [year, batch, lot].filter(Boolean).join("-"),
      trade: "標售",
      address,
      city,
      district,
      areaSqm: sqmMatch ? Number(sqmMatch[0]) : null,
      areaText,
      share,
      zone,
      price: priceMatch ? Number(priceMatch[0]) : null,
      saleDate,
      title: address,
    });
  }
  return items;
}

function textsAfter(block, label) {
  const index = block.indexOf(label);
  if (index < 0) return [];
  let slice = block.slice(index + label.length, index + label.length + 900);
  const stop = slice.indexOf("title-message");
  if (stop >= 0) slice = slice.slice(0, stop);
  return [...slice.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)]
    .map((match) => cleanHtml(match[1]))
    .filter((text) => text && text !== label);
}
