const LIST = "https://bff-house.591.com.tw/v1/web/sale/list";

export async function fetchSaleToken() {
  const response = await fetch("https://sale.591.com.tw/?regionid=1&shType=list&type=2", {
    headers: { "user-agent": browser(), accept: "text/html" },
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  const cookie = response.headers.getSetCookie?.() ?? [];
  const joined = cookie.join(";") || response.headers.get("set-cookie") || "";
  const token = joined.match(/T591_TOKEN=([^;]+)/)?.[1] ?? "";
  if (!token) throw new Error("591 沒有給查詢憑證");
  return token;
}

export async function fetchSalePage(regionId, firstRow, token) {
  const url = new URL(LIST);
  url.searchParams.set("regionid", String(regionId));
  url.searchParams.set("type", "2");
  url.searchParams.set("shType", "list");
  url.searchParams.set("category", "1");
  url.searchParams.set("firstRow", String(firstRow));
  const response = await fetch(url, {
    headers: {
      "user-agent": browser(),
      accept: "application/json",
      device: "pc",
      deviceid: token,
      referer: "https://sale.591.com.tw/",
    },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`591 回應 ${response.status}`);
  const body = await response.json();
  const data = body?.data ?? {};
  const houses = Array.isArray(data.house_list) ? data.house_list : [];
  return {
    total: Number(data.total) || 0,
    items: houses.map((house) => mapSaleHouse(house)).filter((item) => item.city && item.caseNo),
  };
}

export function mapSaleHouse(house, now = new Date()) {
  const clock = now instanceof Date ? now : new Date();
  const city = text(house.region_name);
  const district = text(house.section_name);
  const street = text(house.address || house.street_name);
  const address = `${city}${district}${street}`;
  const wan = numberPrice(house.price) || numberPrice(house.show_price);
  const area = Number(house.area);
  const main = Number(house.mainarea);
  const kind = text(house.kind_name);
  const layout = parseLayout(house.room);
  const floors = parseFloors(house.floor);
  const age = readAge(house, kind);
  const tags = Array.isArray(house.tag) ? house.tag.map((tag) => String(tag)).filter(Boolean).slice(0, 8) : [];
  const trade = house.is_newhouse || Number(house.type) === 8 ? "新建案" : kind === "土地" ? "土地" : "中古屋";
  const ping = area > 0 ? area : null;
  const unit = Number(house.unitprice);
  const unitWan = unit > 0 ? unit : wan > 0 && ping > 0 ? Math.round((wan / ping) * 100) / 100 : null;
  return {
    sourceId: "sale591",
    sourceName: "591售屋",
    caseNo: house.houseid ? `591-${house.houseid}` : "",
    trade,
    title: text(house.title) || address,
    address: address || text(house.title),
    city,
    district,
    areaSqm: ping != null ? Math.round(ping * 3.305785 * 100) / 100 : null,
    areaText: ping != null ? `${ping} 坪` : "",
    share: "",
    layout: text(house.room),
    floor: text(house.floor),
    zone: text(house.layout_origin) || kind,
    price: wan > 0 ? Math.round(wan * 10000) : null,
    saleDate: text(house.refreshtime),
    postedAt: Number(house.posttime) || 0,
    age,
    ageText: ageText(house, kind, age),
    buildYear: age == null ? null : rocYear(clock) - age,
    ping,
    mainPing: main > 0 ? main : null,
    landPing: kind === "土地" ? ping : null,
    rooms: layout.rooms,
    floorFrom: floors.floorFrom,
    floorTo: floors.floorTo,
    shape: text(house.shape_name),
    kind,
    parking: house.has_carport === 1 || tags.some((tag) => tag.includes("車位")),
    landUse: kind === "土地" ? text(house.layout_origin) : "",
    community: text(house.community_name),
    tags,
    unitWan,
    cover: safePhoto(house.photo_url),
    photos: safePhoto(house.photo_url) ? [safePhoto(house.photo_url)] : [],
    photoCount: Math.max(0, Number(house.photoNum) || 0) || (safePhoto(house.photo_url) ? 1 : 0),
  };
}

const PHOTOS = "https://bff-house.591.com.tw/v1/ware/photos";

export function saleHouseId(caseNo) {
  return String(caseNo ?? "").match(/^591-(\d+)$/)?.[1] ?? "";
}

export async function fetchSalePhotos(houseId, token) {
  const url = new URL(PHOTOS);
  url.searchParams.set("id", String(houseId));
  url.searchParams.set("type", "2");
  const response = await fetch(url, {
    headers: {
      "user-agent": browser(),
      accept: "application/json",
      device: "pc",
      deviceid: token,
      referer: "https://sale.591.com.tw/",
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`591 照片回應 ${response.status}`);
  return photosFromAlbum(await response.json());
}

export function photosFromAlbum(body) {
  const photos = [];
  let cover = "";
  for (const group of body?.data?.list ?? []) {
    for (const item of group?.items ?? []) {
      const full = safePhoto(item.photo) || safePhoto(item.origPhoto) || safePhoto(item.thumbPhoto);
      const thumb = safePhoto(item.thumbPhoto) || full;
      if (full) photos.push(full);
      if (!cover || item.isCover) cover = thumb || cover;
    }
  }
  return { photos: mergePhotos([], photos), cover };
}

export function mergePhotos(previous, incoming) {
  const order = [];
  const chosen = new Map();
  function add(url) {
    const safe = safePhoto(url);
    if (!safe) return;
    const key = safe.split("!")[0];
    if (!chosen.has(key)) order.push(key);
    const current = chosen.get(key);
    if (!current || photoRank(safe) > photoRank(current)) chosen.set(key, safe);
  }
  for (const url of previous ?? []) add(url);
  for (const url of incoming ?? []) add(url);
  return order.map((key) => chosen.get(key)).slice(0, 40);
}

export function safePhoto(url) {
  try {
    const parsed = new URL(String(url ?? ""));
    if (parsed.protocol !== "https:") return "";
    if (!/^img\d+\.591\.com\.tw$/.test(parsed.hostname)) return "";
    return parsed.toString();
  } catch {
    return "";
  }
}

function photoRank(url) {
  if (url.includes("1000x")) return 3;
  if (url.includes("water2") && !url.includes("400x300")) return 2;
  return 1;
}

export function rocYear(date = new Date()) {
  const taipei = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  return taipei.getUTCFullYear() - 1911;
}

export function parseLayout(room) {
  const value = String(room ?? "");
  const rooms = value.match(/(\d+)房/);
  return { rooms: rooms ? Number(rooms[1]) : null };
}

export function parseFloors(floor) {
  const value = String(floor ?? "");
  const span = value.match(/(\d+)F~(\d+)F/);
  if (span) return { floorFrom: Number(span[1]), floorTo: Number(span[2]) };
  const whole = value.match(/整棟\/(\d+)F/);
  if (whole) return { floorFrom: 1, floorTo: Number(whole[1]) };
  const one = value.match(/(\d+)F/);
  if (one) return { floorFrom: Number(one[1]), floorTo: Number(one[1]) };
  return { floorFrom: null, floorTo: null };
}

function readAge(house, kind) {
  if (kind === "土地") return null;
  const shown = String(house.showhouseage ?? "");
  if (shown === "-") return null;
  if (shown.includes("個月")) return 0;
  const age = Number(house.houseage);
  if (!Number.isFinite(age) || age < 0 || age > 150) return null;
  if (age === 0 && shown === "") return null;
  return age;
}

function ageText(house, kind, age) {
  if (kind === "土地") return "";
  const shown = String(house.showhouseage ?? "").trim();
  if (!shown || shown === "-") return age == null ? "" : `${age}年`;
  return shown;
}

function numberPrice(value) {
  if (typeof value === "number") return value;
  const match = String(value ?? "").replace(/,/g, "").match(/[\d.]+/);
  return match ? Number(match[0]) : 0;
}

function text(value) {
  return String(value ?? "").replace(/臺/g, "台").replace(/\s+/g, "").trim();
}

function browser() {
  return "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
}
