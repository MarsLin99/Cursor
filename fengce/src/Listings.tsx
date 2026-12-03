import { useEffect, useRef, useState, type PointerEvent as PointerEvt } from "react";

type Change = "new" | "price" | "other" | "same";

type Listing = {
  id: string;
  title: string;
  trade: string;
  address: string;
  city: string;
  district: string;
  areaText: string;
  share: string;
  layout: string;
  floor: string;
  zone: string;
  price: number | null;
  age: number | null;
  ageText?: string;
  buildYear: number | null;
  ping: number | null;
  mainPing: number | null;
  landPing: number | null;
  rooms: number | null;
  shape: string;
  kind: string;
  parking: boolean;
  landUse: string;
  cover: string;
  photos: string[];
  photoCount?: number;
  unitWan?: number | null;
  community?: string;
  tags?: string[];
  saleDate: string;
  caseNo: string;
  sources: { id: string; name: string }[];
  change: Change;
  diffNote: string;
  diffs: { label: string; before: string; after: string }[];
};

type Area = { name: string; stored: number; sourceTotal: number | null; done: boolean };
type District = { name: string; stored: number };
type Report = { id: string; name: string; ok: boolean; count: number; message: string };

type Payload = {
  updatedLabel: string;
  nextLabel: string;
  running: boolean;
  error: string;
  reports: Report[];
  progress: { running: boolean; city: string; written: number; sourceTotal: number; message: string };
  total: number;
  counts: { new: number; price: number; other: number };
  items: Listing[];
  page: number;
  pages: number;
  matched: number;
  areas: Area[];
  districts: District[];
};

const filters: { id: string; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "new", label: "新上架" },
  { id: "price", label: "價錢有變" },
  { id: "other", label: "其他有變" },
];

const changeLabel: Record<Change, string> = {
  new: "新上架",
  price: "價錢有變",
  other: "其他有變",
  same: "沒變",
};

type Criteria = {
  priceMin: string;
  priceMax: string;
  unitMin: string;
  unitMax: string;
  ageMin: string;
  ageMax: string;
  yearMin: string;
  yearMax: string;
  pingMin: string;
  pingMax: string;
  mainMin: string;
  mainMax: string;
  landMin: string;
  landMax: string;
  floorMin: string;
  floorMax: string;
  rooms: string[];
  kinds: string[];
  shapes: string[];
  parking: boolean;
};

const emptyCriteria = (): Criteria => ({
  priceMin: "",
  priceMax: "",
  unitMin: "",
  unitMax: "",
  ageMin: "",
  ageMax: "",
  yearMin: "",
  yearMax: "",
  pingMin: "",
  pingMax: "",
  mainMin: "",
  mainMax: "",
  landMin: "",
  landMax: "",
  floorMin: "",
  floorMax: "",
  rooms: [],
  kinds: [],
  shapes: [],
  parking: false,
});

const roomChoices = [
  { id: "1", label: "1房" },
  { id: "2", label: "2房" },
  { id: "3", label: "3房" },
  { id: "4+", label: "4房以上" },
];
const kindChoices = ["住宅", "套房", "店面", "辦公", "住辦", "廠房", "車位", "土地"];
const shapeChoices = ["公寓", "電梯大樓", "華廈", "透天厝", "別墅"];

const rangeFields: { min: keyof Criteria; max: keyof Criteria; label: string }[] = [
  { min: "priceMin", max: "priceMax", label: "總價（萬）" },
  { min: "unitMin", max: "unitMax", label: "單價（萬/坪）" },
  { min: "ageMin", max: "ageMax", label: "屋齡（年）" },
  { min: "yearMin", max: "yearMax", label: "完工年（民國或西元）" },
  { min: "pingMin", max: "pingMax", label: "坪數" },
  { min: "mainMin", max: "mainMax", label: "主建坪" },
  { min: "landMin", max: "landMax", label: "地坪（土地）" },
  { min: "floorMin", max: "floorMax", label: "樓層" },
];

const cityNames = [
  "台北市", "新北市", "基隆市", "桃園市", "新竹市", "新竹縣", "宜蘭縣",
  "台中市", "苗栗縣", "彰化縣", "南投縣", "雲林縣", "嘉義市", "嘉義縣",
  "台南市", "高雄市", "屏東縣", "花蓮縣", "台東縣", "澎湖縣", "金門縣", "連江縣",
];

function cityHint(area: { stored: number; sourceTotal: number | null; done: boolean }) {
  const count = area.stored.toLocaleString("zh-Hant-TW");
  if (area.done) return `${count} 筆`;
  if (area.sourceTotal) return `寫入中 ${count}`;
  if (area.stored > 0) return `先有 ${count} 筆`;
  return "點這裡看";
}

const SAVE_KEY = "fengce-saved";
const COMPARE_KEY = "fengce-compare";
const sorts = [
  { id: "new", label: "最新刊登" },
  { id: "price-asc", label: "總價低到高" },
  { id: "price-desc", label: "總價高到低" },
  { id: "unit-asc", label: "單價低到高" },
  { id: "unit-desc", label: "單價高到低" },
  { id: "ping-desc", label: "坪數大到小" },
  { id: "ping-asc", label: "坪數小到大" },
  { id: "age-asc", label: "屋齡新到舊" },
  { id: "age-desc", label: "屋齡舊到新" },
];

export function houseCompareIds() {
  return readIds(COMPARE_KEY);
}

function readIds(key: string) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function writeIds(key: string, ids: string[]) {
  localStorage.setItem(key, JSON.stringify(ids.slice(0, key === COMPARE_KEY ? 4 : 100)));
  window.dispatchEvent(new Event("fengce-lists"));
}

function loadCriteria() {
  const criteria = emptyCriteria();
  try {
    const raw = JSON.parse(sessionStorage.getItem("fengce-criteria") || "");
    if (!raw || typeof raw !== "object") return criteria;
    const bag = criteria as unknown as Record<string, string>;
    for (const field of rangeFields) {
      if (typeof raw[field.min] === "string") bag[field.min] = raw[field.min];
      if (typeof raw[field.max] === "string") bag[field.max] = raw[field.max];
    }
    if (Array.isArray(raw.rooms)) criteria.rooms = raw.rooms.filter((item: unknown) => typeof item === "string");
    if (Array.isArray(raw.kinds)) criteria.kinds = raw.kinds.filter((item: unknown) => typeof item === "string");
    if (Array.isArray(raw.shapes)) criteria.shapes = raw.shapes.filter((item: unknown) => typeof item === "string");
    criteria.parking = Boolean(raw.parking);
  } catch {
    return criteria;
  }
  return criteria;
}

function money(value: number | null) {
  if (value == null) return "售價未公開";
  if (value >= 10000) {
    const wan = value / 10000;
    const digits = wan >= 100 ? 0 : 2;
    return `${wan.toLocaleString("zh-Hant-TW", { maximumFractionDigits: digits, minimumFractionDigits: 0 })} 萬`;
  }
  return `${Math.round(value).toLocaleString("zh-Hant-TW")} 元`;
}

function unitNumber(item: Listing) {
  if (item.unitWan == null || item.unitWan <= 0) return "";
  return `${item.unitWan.toLocaleString("zh-Hant-TW", { maximumFractionDigits: 2 })} 萬/坪`;
}

function ageLabel(item: Listing) {
  if (item.ageText) return item.ageText;
  if (item.age == null) return "";
  return item.age === 0 ? "未滿1年" : `${item.age}年`;
}

function ping(areaText: string) {
  if (areaText.includes("坪")) return "";
  const parts = areaText.split("、").map((part) => part.match(/[\d.]+/));
  const total = parts.reduce((sum, match) => sum + (match ? Number(match[0]) : 0), 0);
  if (!total) return "";
  const label = parts.length > 1 ? "合計約" : "約";
  return `，${label} ${(total / 3.305785).toFixed(2)} 坪`;
}

export function Listings() {
  const [city, setCity] = useState(() => sessionStorage.getItem("fengce-city") ?? "");
  const [district, setDistrict] = useState(() => sessionStorage.getItem("fengce-district") ?? "");
  const [change, setChange] = useState(() => sessionStorage.getItem("fengce-change") || "all");
  const [query, setQuery] = useState(() => sessionStorage.getItem("fengce-q") || "");
  const [q, setQ] = useState(query);
  const [criteria, setCriteria] = useState<Criteria>(loadCriteria);
  const [sort, setSort] = useState(() => sessionStorage.getItem("fengce-sort") || "new");
  const [savedOnly, setSavedOnly] = useState(() => sessionStorage.getItem("fengce-saved-only") === "1");
  const [saved, setSaved] = useState(() => readIds(SAVE_KEY));
  const [compare, setCompare] = useState(() => readIds(COMPARE_KEY));
  const [page, setPage] = useState(1);
  const [pageDraft, setPageDraft] = useState("1");
  const [data, setData] = useState<Payload | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [failed, setFailed] = useState("");
  const [selectedId, setSelectedId] = useState(() => readHouseId(window.location.hash));
  const [rechoose, setRechoose] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(() => criteriaActive(loadCriteria()));
  const listRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onHash = () => setSelectedId(readHouseId(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    sessionStorage.setItem("fengce-city", city);
    sessionStorage.setItem("fengce-district", district);
    sessionStorage.setItem("fengce-change", change);
    sessionStorage.setItem("fengce-q", query);
    sessionStorage.setItem("fengce-sort", sort);
    sessionStorage.setItem("fengce-saved-only", savedOnly ? "1" : "0");
    sessionStorage.setItem("fengce-criteria", JSON.stringify(criteria));
  }, [city, district, change, query, sort, savedOnly, criteria]);

  useEffect(() => {
    const timer = window.setTimeout(() => setQ(query), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const sync = () => {
      setSaved(readIds(SAVE_KEY));
      setCompare(readIds(COMPARE_KEY));
    };
    window.addEventListener("fengce-lists", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("fengce-lists", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  useEffect(() => {
    let stop = false;
    let timer = 0;
    async function load(quiet = false) {
      if (!quiet) setListLoading(true);
      if (savedOnly && saved.length === 0) {
        setData((current) => current ? { ...current, items: [], matched: 0, pages: 1, page: 1 } : current);
        setListLoading(false);
        return;
      }
      try {
        const params = new URLSearchParams({ change, q, page: String(page), sort });
        if (savedOnly) params.set("ids", saved.join(","));
        else {
          params.set("city", city);
          params.set("district", district);
        }
        appendCriteria(params, criteria);
        const response = await fetch(`/api/listings?${params}`);
        if (!response.ok) throw new Error(String(response.status));
        const body = (await response.json()) as Payload;
        if (stop) return;
        setData((current) => savedOnly && current?.districts?.length && !body.districts.length
          ? { ...body, areas: current.areas, districts: current.districts }
          : body);
        setFailed("");
        if (body.running && !savedOnly) timer = window.setTimeout(() => void load(true), 1500);
      } catch {
        if (!stop) setFailed("物件服務沒有回應。請確認已經在 fengce 資料夾執行 npm run dev。");
      } finally {
        if (!stop && !quiet) setListLoading(false);
      }
    }
    void load();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [city, district, change, q, page, criteria, sort, savedOnly, saved]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
  }, [city, district, change, q, page, criteria, sort, savedOnly]);

  useEffect(() => {
    if (detailRef.current) detailRef.current.scrollTop = 0;
    if (window.matchMedia("(max-width: 860px)").matches) window.scrollTo({ top: 0 });
  }, [selectedId]);

  useEffect(() => {
    if (data?.page) setPageDraft(String(data.page));
  }, [data?.page]);

  const [detail, setDetail] = useState<Listing | null>(null);
  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    const onPage = data?.items.find((item) => item.id === selectedId);
    if (onPage) {
      setDetail(onPage);
      return;
    }
    let stop = false;
    void fetch(`/api/listings/${encodeURIComponent(selectedId)}`)
      .then(async (response) => (response.ok ? ((await response.json()) as Listing) : null))
      .then((item) => {
        if (stop) return;
        setDetail(item);
        if (item?.city) setCity((current) => current || item.city);
      })
      .catch(() => {
        if (!stop) setDetail(null);
      });
    return () => {
      stop = true;
    };
  }, [selectedId, data]);

  function pickCity(name: string) {
    setCity(name);
    setDistrict("");
    setPage(1);
    setChange("all");
    setRechoose(false);
    if (window.location.hash.startsWith("#/house/")) window.location.hash = "#/";
  }

  function pickDistrict(name: string) {
    setDistrict(name);
    setPage(1);
    setSavedOnly(false);
    if (window.location.hash.startsWith("#/house/")) window.location.hash = "#/";
  }

  function toggleSaved(id: string) {
    const next = saved.includes(id) ? saved.filter((item) => item !== id) : [id, ...saved];
    setSaved(next);
    writeIds(SAVE_KEY, next);
  }

  function toggleCompare(id: string) {
    const next = compare.includes(id) ? compare.filter((item) => item !== id) : compare.length >= 4 ? compare : [...compare, id];
    setCompare(next);
    writeIds(COMPARE_KEY, next);
  }

  const areas = data?.areas ?? cityNames.map((name) => ({ name, stored: 0, sourceTotal: null, done: false }));
  const selected = detail;
  const progress = data?.progress;

  const browsing = Boolean(city) && !rechoose;

  return (
    <section className={["listings", selected ? "has-detail" : "", browsing ? "has-city" : ""].filter(Boolean).join(" ")}>
      {!browsing && (
        <>
          <h1 className="ask">要看哪裡的房子？</h1>
          <p className="steps">先按縣市，再按區。下面只列出那個地區的物件。</p>
          <p className="lede">
            公開清單會寫進你選的縣市，用厝冊自己的欄位排。點開留在本站。
          </p>
        </>
      )}
      {browsing && (
        <div className="where">
          <strong>{district ? `${city}${district}` : `${city}全區`}</strong>
          <button type="button" onClick={() => setRechoose(true)}>換縣市</button>
        </div>
      )}
      {!browsing && (
        <div className={selected ? "picker has-item" : "picker"}>
          <div className="city-grid" role="group" aria-label="縣市">
            {areas.map((area) => (
              <button
                key={area.name}
                type="button"
                className={city === area.name ? "city on" : "city"}
                onClick={() => pickCity(area.name)}
              >
                <strong>{area.name}</strong>
                <small>{cityHint(area)}</small>
              </button>
            ))}
          </div>
        </div>
      )}

      {progress?.message && <p className="status">{progress.message}</p>}
      {failed && <p className="none">{failed}</p>}
      {data?.error && <p className="none">{data.error}</p>}

      {city && (
        <div className={selected ? "layout has-item" : "layout"}>
          <div className="list-pane">
            <div className="list-tools">
            <h2 className="ask-sub">{city}的哪個區？</h2>
            <div className="filters" role="group" aria-label="行政區">
              <button type="button" className={district === "" ? "chip on" : "chip"} onClick={() => pickDistrict("")}>
                全區
              </button>
              {(data?.districts ?? []).map((item) => (
                <button
                  key={item.name}
                  type="button"
                  className={district === item.name ? "chip on" : "chip"}
                  onClick={() => pickDistrict(item.name)}
                >
                  {item.name}
                  {item.stored > 0 ? ` ${item.stored}` : ""}
                </button>
              ))}
            </div>
            <button type="button" className="filters-toggle" onClick={() => setFiltersOpen((open) => !open)}>
              {filtersOpen ? "收合篩選" : "篩選條件"}
              {criteriaActive(criteria) ? "（已設定）" : ""}
            </button>
            <CriteriaForm
              open={filtersOpen}
              criteria={criteria}
              onChange={(next) => {
                setCriteria(next);
                setPage(1);
              }}
              onClear={() => {
                setCriteria(emptyCriteria());
                setPage(1);
              }}
            />
            <div className="filters" role="group" aria-label="異動">
              {filters.map((filter) => (
                <button
                  key={filter.id}
                  type="button"
                  className={change === filter.id ? "chip on" : "chip"}
                  onClick={() => {
                    setChange(filter.id);
                    setPage(1);
                  }}
                >
                  {filter.label}
                  {filter.id === "new" && data ? ` ${data.counts.new}` : ""}
                  {filter.id === "price" && data ? ` ${data.counts.price}` : ""}
                </button>
              ))}
            </div>
            <label className="search">
              <span>在{district || city}裡找</span>
              <input
                value={query}
                placeholder="路名、社區、案號"
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(1);
                }}
              />
            </label>
            </div>
            <div className="house-scroll" ref={listRef}>
            <div className="result-bar">
              <p className="count">
                {listLoading ? "讀取中" : savedOnly ? `收藏 ${data ? data.matched.toLocaleString("zh-Hant-TW") : 0} 筆，不限縣市` : data ? `${data.matched.toLocaleString("zh-Hant-TW")} 筆` : "讀取中"}
              </p>
              <label className="sort">
                <span>排序</span>
                <select
                  aria-label="排序"
                  value={sort}
                  onChange={(event) => {
                    setSort(event.target.value);
                    setPage(1);
                  }}
                >
                  {sorts.map((item) => (
                    <option key={item.id} value={item.id}>{item.label}</option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className={savedOnly ? "chip on" : "chip"}
                onClick={() => {
                  setSavedOnly((current) => !current);
                  setPage(1);
                }}
              >
                收藏 {saved.length}
              </button>
              <button type="button" className="chip" onClick={() => { window.location.hash = "#/compare"; }}>
                比較 {compare.length}
              </button>
            </div>
            {criteriaActive(criteria) && (
              <div className="filters" role="group" aria-label="目前條件">
                {activeChips(criteria).map((chip) => (
                  <button key={chip.id} type="button" className="chip on" onClick={() => { setCriteria(chip.clear(criteria)); setPage(1); }}>
                    {chip.label} ×
                  </button>
                ))}
              </div>
            )}
            <ul className="house-list">
              {(listLoading && savedOnly ? [] : data?.items ?? []).map((item) => (
                <li key={item.id}>
                  <article className={selectedId === item.id ? "house-card current" : "house-card"}>
                    <button
                      type="button"
                      className="card-open"
                      onClick={() => {
                        window.location.hash = `#/house/${encodeURIComponent(item.id)}`;
                      }}
                    >
                      <Cover item={item} />
                      <span className="tags">
                        <i>{item.district || item.city}</i>
                        <i>{item.trade}</i>
                        {item.change !== "same" && (
                          <i className={`change change-${item.change}`}>{changeLabel[item.change]}</i>
                        )}
                        {(item.tags ?? []).slice(0, 2).map((tag) => (
                          <i key={tag}>{tag}</i>
                        ))}
                      </span>
                      <strong>{item.title}</strong>
                      {item.community ? <span className="community">{item.community}</span> : null}
                      <em>
                        {money(item.price)}
                        {unitNumber(item) ? ` · 單價 ${unitNumber(item)}` : ""}
                        {ageLabel(item) ? ` · ${ageLabel(item)}` : ""}
                        {item.layout ? ` · ${item.layout}` : ""}
                        {item.ping != null ? ` · ${item.ping}坪` : item.areaText ? ` · ${item.areaText}` : ""}
                        {item.floor ? ` · ${item.floor}` : ""}
                        {item.landPing != null ? ` · 地坪${item.landPing}坪` : ""}
                      </em>
                    </button>
                    <div className="card-actions">
                      <button type="button" className={saved.includes(item.id) ? "on" : ""} onClick={() => toggleSaved(item.id)}>
                        {saved.includes(item.id) ? "已收藏" : "收藏"}
                      </button>
                      <button
                        type="button"
                        className={compare.includes(item.id) ? "on" : ""}
                        disabled={compare.length >= 4 && !compare.includes(item.id)}
                        onClick={() => toggleCompare(item.id)}
                      >
                        {compare.includes(item.id) ? "已加入" : "比較"}
                      </button>
                    </div>
                  </article>
                </li>
              ))}
            </ul>
            {data && data.matched === 0 && !listLoading && (
              <p className="none">
                {savedOnly
                  ? "還沒有收藏。在房子上按「收藏」，之後可以從這裡找回來。"
                  : criteriaActive(criteria)
                  ? "沒有符合這些條件的物件。可以拿掉上面的條件。"
                  : data.running
                    ? "這個地區還在寫入，請稍等。"
                    : "這個地區目前沒有物件。"}
              </p>
            )}
            {data && data.pages > 1 && (
              <div className="pager">
                <button type="button" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>
                  上一頁
                </button>
                <span>
                  {data.page} / {data.pages}
                </span>
                <button type="button" disabled={data.page >= data.pages} onClick={() => setPage(data.page + 1)}>
                  下一頁
                </button>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    const next = Number(pageDraft);
                    if (next >= 1 && next <= data.pages) setPage(next);
                  }}
                >
                  <input
                    aria-label="頁碼"
                    inputMode="numeric"
                    value={pageDraft}
                    onChange={(event) => setPageDraft(event.target.value)}
                  />
                  <button type="submit">前往</button>
                </form>
              </div>
            )}
            {data && data.reports.length > 0 && (
              <details className="reports">
                <summary>其他網站為什麼沒有全部放進來</summary>
                <ul>
                  {data.reports
                    .filter((report) => report.id !== "sale591")
                    .map((report) => (
                      <li key={report.id}>
                        <strong>{report.name}</strong>
                        <span>
                          {report.ok ? `寫入 ${report.count} 筆。` : ""}
                          {report.message}
                        </span>
                      </li>
                    ))}
                </ul>
              </details>
            )}
            </div>
          </div>
          <div className="detail-pane" ref={detailRef}>
            {selected ? (
              <House
                item={selected}
                saved={saved.includes(selected.id)}
                compared={compare.includes(selected.id)}
                compareFull={compare.length >= 4 && !compare.includes(selected.id)}
                onSave={() => toggleSaved(selected.id)}
                onCompare={() => toggleCompare(selected.id)}
                onBack={() => { window.location.hash = "#/"; }}
              />
            ) : (
              <div className="placeholder">
                <h2>選一筆物件</h2>
                <p>點左邊的房子。內容留在本站，不會另開 591 或其他網站。</p>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function CriteriaForm({
  criteria,
  open,
  onChange,
  onClear,
}: {
  criteria: Criteria;
  open: boolean;
  onChange: (next: Criteria) => void;
  onClear: () => void;
}) {
  function setField(key: keyof Criteria, value: string) {
    onChange({ ...criteria, [key]: value });
  }
  function toggle(key: "rooms" | "kinds" | "shapes", id: string) {
    const current = criteria[key];
    const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
    onChange({ ...criteria, [key]: next });
  }
  return (
    <form className={open ? "criteria" : "criteria is-shut"} onSubmit={(event) => event.preventDefault()}>
      <div className="criteria-head">
        <h2>篩選條件</h2>
        <button type="button" onClick={onClear} disabled={!criteriaActive(criteria)}>
          清除條件
        </button>
      </div>
      <div className="ranges">
        {rangeFields.map((field) => (
          <label key={field.label} className="range">
            <span>{field.label}</span>
            <span className="range-inputs">
              <input
                inputMode="decimal"
                placeholder="最低"
                aria-label={`${field.label}最低`}
                value={String(criteria[field.min])}
                onChange={(event) => setField(field.min, event.target.value)}
              />
              <em>到</em>
              <input
                inputMode="decimal"
                placeholder="最高"
                aria-label={`${field.label}最高`}
                value={String(criteria[field.max])}
                onChange={(event) => setField(field.max, event.target.value)}
              />
            </span>
          </label>
        ))}
      </div>
      <div className="choice-row">
        <span>房數</span>
        <div className="filters" role="group" aria-label="房數">
          {roomChoices.map((choice) => (
            <button
              key={choice.id}
              type="button"
              className={criteria.rooms.includes(choice.id) ? "chip on" : "chip"}
              onClick={() => toggle("rooms", choice.id)}
            >
              {choice.label}
            </button>
          ))}
        </div>
      </div>
      <div className="choice-row">
        <span>類型</span>
        <div className="filters" role="group" aria-label="類型">
          {kindChoices.map((choice) => (
            <button
              key={choice}
              type="button"
              className={criteria.kinds.includes(choice) ? "chip on" : "chip"}
              onClick={() => toggle("kinds", choice)}
            >
              {choice}
            </button>
          ))}
        </div>
      </div>
      <div className="choice-row">
        <span>型態</span>
        <div className="filters" role="group" aria-label="型態">
          {shapeChoices.map((choice) => (
            <button
              key={choice}
              type="button"
              className={criteria.shapes.includes(choice) ? "chip on" : "chip"}
              onClick={() => toggle("shapes", choice)}
            >
              {choice}
            </button>
          ))}
        </div>
      </div>
      {rangeError(criteria) && <p className="none">{rangeError(criteria)}</p>}
      <div className="choice-row">
        <span>車位</span>
        <div className="filters" role="group" aria-label="車位">
          <button
            type="button"
            className={criteria.parking ? "chip on" : "chip"}
            onClick={() => onChange({ ...criteria, parking: !criteria.parking })}
          >
            要有車位
          </button>
        </div>
      </div>
    </form>
  );
}

function appendCriteria(params: URLSearchParams, criteria: Criteria) {
  for (const field of rangeFields) {
    const min = String(criteria[field.min]).trim();
    const max = String(criteria[field.max]).trim();
    if (min) params.set(field.min, min);
    if (max) params.set(field.max, max);
  }
  if (criteria.rooms.length) params.set("rooms", criteria.rooms.join(","));
  if (criteria.kinds.length) params.set("kinds", criteria.kinds.join(","));
  if (criteria.shapes.length) params.set("shapes", criteria.shapes.join(","));
  if (criteria.parking) params.set("parking", "1");
}

function rangeError(criteria: Criteria) {
  for (const field of rangeFields) {
    const min = String(criteria[field.min]).trim();
    const max = String(criteria[field.max]).trim();
    if (min && max && Number(min) > Number(max)) return `${field.label}的最低比最高還高。`;
  }
  return "";
}

function activeChips(criteria: Criteria) {
  const chips: { id: string; label: string; clear: (current: Criteria) => Criteria }[] = [];
  for (const field of rangeFields) {
    const min = String(criteria[field.min]).trim();
    const max = String(criteria[field.max]).trim();
    if (!min && !max) continue;
    chips.push({
      id: field.label,
      label: `${field.label} ${min || "不限"}–${max || "不限"}`,
      clear: (current) => ({ ...current, [field.min]: "", [field.max]: "" }),
    });
  }
  for (const room of criteria.rooms) {
    chips.push({
      id: `room-${room}`,
      label: roomChoices.find((choice) => choice.id === room)?.label ?? room,
      clear: (current) => ({ ...current, rooms: current.rooms.filter((item) => item !== room) }),
    });
  }
  for (const kind of criteria.kinds) {
    chips.push({
      id: `kind-${kind}`,
      label: kind,
      clear: (current) => ({ ...current, kinds: current.kinds.filter((item) => item !== kind) }),
    });
  }
  for (const shape of criteria.shapes) {
    chips.push({
      id: `shape-${shape}`,
      label: shape,
      clear: (current) => ({ ...current, shapes: current.shapes.filter((item) => item !== shape) }),
    });
  }
  if (criteria.parking) {
    chips.push({
      id: "parking",
      label: "要有車位",
      clear: (current) => ({ ...current, parking: false }),
    });
  }
  return chips;
}

function criteriaActive(criteria: Criteria) {
  return rangeFields.some((field) => String(criteria[field.min]).trim() || String(criteria[field.max]).trim())
    || criteria.rooms.length > 0
    || criteria.kinds.length > 0
    || criteria.shapes.length > 0
    || criteria.parking;
}

function House({
  item,
  saved,
  compared,
  compareFull,
  onSave,
  onCompare,
  onBack,
}: {
  item: Listing;
  saved: boolean;
  compared: boolean;
  compareFull: boolean;
  onSave: () => void;
  onCompare: () => void;
  onBack: () => void;
}) {
  const rows = [
    { label: "地區", value: `${item.city}${item.district}` },
    { label: "地址", value: item.address },
    { label: "社區", value: item.community || "" },
    { label: "總價", value: money(item.price) },
    { label: "單價", value: unitNumber(item) },
    { label: "屋齡", value: ageLabel(item) },
    { label: "完工年", value: item.buildYear != null ? `民國 ${item.buildYear} 年` : "" },
    { label: "格局", value: item.layout },
    { label: "樓層", value: item.floor },
    { label: "坪數", value: item.ping != null ? `${item.ping} 坪` : item.areaText ? `${item.areaText}${ping(item.areaText)}` : "" },
    { label: "主建坪", value: item.mainPing != null ? `${item.mainPing} 坪` : "" },
    { label: "地坪", value: item.landPing != null ? `${item.landPing} 坪` : "" },
    { label: "型態", value: item.shape },
    { label: "類型", value: item.kind || item.trade },
    { label: "車位", value: item.parking ? "有" : "" },
    { label: "用地", value: item.landUse },
    { label: "使用分區", value: item.zone },
    { label: "持分", value: item.share },
    { label: "日期", value: item.saleDate },
    { label: "編號", value: item.caseNo },
    { label: "來源", value: item.sources.map((source) => source.name).join("、") },
    { label: "和上一輪的差別", value: item.change === "same" ? "" : item.diffNote },
  ].filter((row) => row.value);
  return (
    <article className="dossier">
      <button type="button" className="back" onClick={onBack}>
        返回列表
      </button>
      <div className="dossier-actions">
        <button type="button" onClick={onSave}>{saved ? "已收藏" : "收藏這筆"}</button>
        <button type="button" onClick={onCompare} disabled={compareFull}>
          {compared ? "移出比較" : compareFull ? "比較已滿四筆" : "加入比較"}
        </button>
      </div>
      <Gallery item={item} />
      {item.change !== "same" && <span className={`change change-${item.change}`}>{changeLabel[item.change]}</span>}
      <h2>{item.title}</h2>
      <dl className="spec">
        {rows.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

function Cover({ item }: { item: Listing }) {
  const ready = item.cover || item.photos?.[0] || "";
  const [src, setSrc] = useState(ready);
  const [settled, setSettled] = useState(Boolean(ready) || !String(item.caseNo ?? "").startsWith("591-"));
  useEffect(() => {
    const first = item.cover || item.photos?.[0] || "";
    if (first) {
      setSrc(first);
      setSettled(true);
      return;
    }
    if (!String(item.caseNo ?? "").startsWith("591-")) {
      setSrc("");
      setSettled(true);
      return;
    }
    let stop = false;
    setSettled(false);
    fetch(`/api/listings/${encodeURIComponent(item.id)}/photos`)
      .then(async (response) => (response.ok ? response.json() : null))
      .then((body: { photos?: string[]; cover?: string } | null) => {
        if (stop) return;
        setSrc(body?.cover || body?.photos?.[0] || "");
      })
      .catch(() => {
        if (!stop) setSrc("");
      })
      .finally(() => {
        if (!stop) setSettled(true);
      });
    return () => {
      stop = true;
    };
  }, [item.id, item.cover, item.caseNo, item.photos]);
  if (!src) return <span className="photo empty">{settled ? "沒有照片" : ""}</span>;
  const count = Math.max(item.photoCount || 0, item.photos?.length || 0);
  return (
    <span className="cover-wrap">
      <img className="photo" alt="" src={src} referrerPolicy="no-referrer" />
      {count > 1 && <span className="photo-count">{count} 張</span>}
    </span>
  );
}

function Gallery({ item }: { item: Listing }) {
  const initial = item.photos?.length ? item.photos : item.cover ? [item.cover] : [];
  const [photos, setPhotos] = useState(initial);
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);

  useEffect(() => {
    const first = item.photos?.length ? item.photos : item.cover ? [item.cover] : [];
    setPhotos(first);
    setIndex(0);
    setOpen(false);
    if (!String(item.caseNo ?? "").startsWith("591-")) return;
    let stop = false;
    fetch(`/api/listings/${encodeURIComponent(item.id)}/photos`)
      .then(async (response) => (response.ok ? response.json() : null))
      .then((body: { photos?: string[] } | null) => {
        if (!stop && body?.photos?.length) setPhotos(body.photos);
      })
      .catch(() => {});
    return () => {
      stop = true;
    };
  }, [item.id]);

  useEffect(() => {
    const total = photos.length;
    if (total < 2) return;
    for (const delta of [-1, 1]) {
      const image = new Image();
      image.src = photos[(index + delta + total) % total];
    }
  }, [index, photos]);

  useEffect(() => {
    const total = photos.length;
    const onKey = (event: KeyboardEvent) => {
      const el = event.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        const delta = event.key === "ArrowLeft" ? -1 : 1;
        setIndex((current) => (total <= 1 ? current : (current + delta + total) % total));
      }
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [photos.length]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  useEffect(() => {
    stripRef.current?.querySelector("button.on")?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [index, photos.length]);

  const go = (delta: number) => {
    setIndex((current) => {
      const total = photos.length;
      if (total <= 1) return current;
      return (current + delta + total) % total;
    });
  };

  const onPointerDown = (event: PointerEvt) => {
    if ((event.target as HTMLElement).closest("button")) return;
    origin.current = { x: event.clientX, y: event.clientY };
    swiped.current = false;
  };
  const onPointerUp = (event: PointerEvt) => {
    if (!origin.current) return;
    const dx = event.clientX - origin.current.x;
    const dy = event.clientY - origin.current.y;
    origin.current = null;
    if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy)) {
      swiped.current = true;
      go(dx < 0 ? 1 : -1);
    }
  };
  const openLarge = () => {
    if (swiped.current) {
      swiped.current = false;
      return;
    }
    setOpen(true);
  };

  if (!photos.length) return <p className="photo empty">沒有照片</p>;
  const many = photos.length > 1;
  return (
    <div className="gallery">
      <Stage
        photos={photos}
        index={index}
        many={many}
        go={go}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onOpen={openLarge}
      />
      {many && (
        <div className="thumbs" role="group" aria-label="照片" ref={stripRef}>
          {photos.map((url, photoIndex) => (
            <button
              key={url}
              type="button"
              className={photoIndex === index ? "on" : ""}
              aria-label={`第 ${photoIndex + 1} 張`}
              onClick={() => setIndex(photoIndex)}
            >
              <img alt="" src={url} referrerPolicy="no-referrer" />
            </button>
          ))}
        </div>
      )}
      {open && (
        <div className="lightbox" role="dialog" aria-modal="true" aria-label="照片" onClick={() => setOpen(false)}>
          <button ref={closeRef} type="button" className="lightbox-close" onClick={() => setOpen(false)}>
            關閉
          </button>
          <div className="lightbox-panel" onClick={(event) => event.stopPropagation()}>
            <Stage
              photos={photos}
              index={index}
              many={many}
              large
              go={go}
              onPointerDown={onPointerDown}
              onPointerUp={onPointerUp}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function Stage({
  photos,
  index,
  many,
  large,
  go,
  onPointerDown,
  onPointerUp,
  onOpen,
}: {
  photos: string[];
  index: number;
  many: boolean;
  large?: boolean;
  go: (delta: number) => void;
  onPointerDown: (event: PointerEvt) => void;
  onPointerUp: (event: PointerEvt) => void;
  onOpen?: () => void;
}) {
  return (
    <div className={large ? "stage large" : "stage"} onPointerDown={onPointerDown} onPointerUp={onPointerUp}>
      <img
        className="hero"
        alt=""
        src={photos[index]}
        referrerPolicy="no-referrer"
        draggable={false}
        onClick={onOpen}
      />
      {many && (
        <>
          <button type="button" className="gallery-nav prev" aria-label="上一張" onClick={() => go(-1)}>
            <span aria-hidden="true">‹</span>
          </button>
          <button type="button" className="gallery-nav next" aria-label="下一張" onClick={() => go(1)}>
            <span aria-hidden="true">›</span>
          </button>
        </>
      )}
      <span className="gallery-count" aria-live="polite">
        {index + 1} / {photos.length}
      </span>
      {onOpen && <button type="button" className="enlarge" onClick={onOpen}>放大</button>}
    </div>
  );
}

export function HouseCompare() {
  const [ids, setIds] = useState(() => readIds(COMPARE_KEY));
  const [items, setItems] = useState<Listing[]>([]);
  const [missing, setMissing] = useState(0);
  useEffect(() => {
    const sync = () => setIds(readIds(COMPARE_KEY));
    window.addEventListener("fengce-lists", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("fengce-lists", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  useEffect(() => {
    if (!ids.length) {
      setItems([]);
      setMissing(0);
      return;
    }
    let stop = false;
    const params = new URLSearchParams({ ids: ids.join(","), page: "1" });
    void fetch(`/api/listings?${params}`)
      .then(async (response) => (response.ok ? response.json() : null))
      .then((body: { items?: Listing[] } | null) => {
        if (stop) return;
        const found = body?.items ?? [];
        const byId = new Map(found.map((item) => [item.id, item]));
        setItems(ids.map((id) => byId.get(id)).filter((item): item is Listing => Boolean(item)));
        setMissing(ids.length - found.length);
      })
      .catch(() => {
        if (!stop) setItems([]);
      });
    return () => {
      stop = true;
    };
  }, [ids]);

  function remove(id: string) {
    const next = ids.filter((item) => item !== id);
    setIds(next);
    writeIds(COMPARE_KEY, next);
  }

  const fields: { label: string; value: (item: Listing) => string }[] = [
    { label: "總價", value: (item) => money(item.price) },
    { label: "單價", value: (item) => unitNumber(item) || "沒有" },
    { label: "坪數", value: (item) => (item.ping != null ? `${item.ping} 坪` : item.areaText || "沒有") },
    { label: "屋齡", value: (item) => ageLabel(item) || "沒有" },
    { label: "格局", value: (item) => item.layout || "沒有" },
    { label: "樓層", value: (item) => item.floor || "沒有" },
    { label: "型態", value: (item) => item.shape || "沒有" },
    { label: "類型", value: (item) => item.kind || item.trade },
    { label: "車位", value: (item) => (item.parking ? "有" : "沒寫") },
    { label: "社區", value: (item) => item.community || "沒有" },
    { label: "地址", value: (item) => item.address },
  ];

  return (
    <section className="compare">
      <header>
        <h2>比較房子</h2>
        <p>最多四筆。欄位並排，方便看總價、單價和坪數差多少。</p>
        {items.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setIds([]);
              writeIds(COMPARE_KEY, []);
            }}
          >
            清空比較
          </button>
        )}
      </header>
      {missing > 0 && <p className="none">{missing} 筆已經不在冊上。</p>}
      {items.length < 2 ? (
        <p className="none">
          {items.length === 0 ? "在物件上按「比較」，再回到這裡並排。" : "再加一筆，就能並排。"}
        </p>
      ) : (
        <div className="table-wrap">
          <table>
            <caption>已選房子的條件對照</caption>
            <thead>
              <tr>
                <th>欄位</th>
                {items.map((item) => (
                  <th key={item.id} scope="col">
                    <button type="button" className="text-button" onClick={() => { window.location.hash = `#/house/${encodeURIComponent(item.id)}`; }}>
                      {item.title}
                    </button>
                    <button type="button" className="tiny" onClick={() => remove(item.id)}>移出</button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {fields.map((field) => (
                <tr key={field.label}>
                  <th scope="row">{field.label}</th>
                  {items.map((item) => (
                    <td key={item.id}>{field.value(item)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function readHouseId(hash: string) {
  const path = hash.replace(/^#/, "");
  if (!path.startsWith("/house/")) return "";
  return decodeURIComponent(path.slice("/house/".length));
}
