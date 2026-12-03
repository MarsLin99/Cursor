import { useEffect, useState } from "react";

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

function money(value: number | null) {
  if (value == null) return "售價未公開";
  if (value >= 10000) {
    const wan = value / 10000;
    const digits = wan >= 100 ? 0 : 2;
    return `${wan.toLocaleString("zh-Hant-TW", { maximumFractionDigits: digits, minimumFractionDigits: 0 })} 萬`;
  }
  return `${Math.round(value).toLocaleString("zh-Hant-TW")} 元`;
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
  const [change, setChange] = useState("all");
  const [query, setQuery] = useState("");
  const [criteria, setCriteria] = useState<Criteria>(emptyCriteria);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Payload | null>(null);
  const [failed, setFailed] = useState("");
  const [selectedId, setSelectedId] = useState(() => readHouseId(window.location.hash));

  useEffect(() => {
    const onHash = () => setSelectedId(readHouseId(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    sessionStorage.setItem("fengce-city", city);
    sessionStorage.setItem("fengce-district", district);
  }, [city, district]);

  useEffect(() => {
    let stop = false;
    let timer = 0;
    async function load() {
      try {
        const params = new URLSearchParams({ city, district, change, q: query, page: String(page) });
        appendCriteria(params, criteria);
        const response = await fetch(`/api/listings?${params}`);
        if (!response.ok) throw new Error(String(response.status));
        const body = (await response.json()) as Payload;
        if (stop) return;
        setData(body);
        setFailed("");
        if (body.running) timer = window.setTimeout(() => void load(), 1500);
      } catch {
        if (!stop) setFailed("物件服務沒有回應。請確認已經在 fengce 資料夾執行 npm run dev。");
      }
    }
    void load();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [city, district, change, query, page, criteria]);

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
        if (!stop) setDetail(item);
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
    if (window.location.hash.startsWith("#/house/")) window.location.hash = "#/";
  }

  function pickDistrict(name: string) {
    setDistrict(name);
    setPage(1);
    if (window.location.hash.startsWith("#/house/")) window.location.hash = "#/";
  }

  const areas = data?.areas ?? cityNames.map((name) => ({ name, stored: 0, sourceTotal: null, done: false }));
  const selected = detail;
  const progress = data?.progress;

  return (
    <section className={selected ? "listings has-detail" : "listings"}>
      <h1 className="ask">要看哪裡的房子？</h1>
      <p className="steps">先按縣市，再按區。下面只列出那個地區的物件。</p>
      <p className="lede">
        591 正在賣的房子會寫進你選的縣市。國產署正在招標的土地也放在同一個縣市，類型寫「標售」。樂屋網、法拍和銀行拍賣沒有整批公開清單，所以沒有放進來。
      </p>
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
        {city && (
          <>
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
          </>
        )}
      </div>

      {progress?.message && <p className="status">{progress.message}</p>}
      {failed && <p className="none">{failed}</p>}
      {data?.error && <p className="none">{data.error}</p>}

      {city && (
        <CriteriaForm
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
      )}

      {city && (
        <div className={selected ? "layout has-item" : "layout"}>
          <div className="list-pane">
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
            <p className="count">
              {data ? `${data.matched.toLocaleString("zh-Hant-TW")} 筆` : "讀取中"}
              {data ? `。上一輪 ${data.updatedLabel}。下一輪 ${data.nextLabel}。` : ""}
            </p>
            <ul className="house-list">
              {(data?.items ?? []).map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={selectedId === item.id ? "card current" : "card"}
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
                    </span>
                    <strong>{item.title}</strong>
                    <em>
                      {money(item.price)}
                      {item.age != null ? ` · ${item.age}年` : ""}
                      {item.layout ? ` · ${item.layout}` : ""}
                      {item.ping != null ? ` · ${item.ping}坪` : item.areaText ? ` · ${item.areaText}` : ""}
                      {item.landPing != null ? ` · 地坪${item.landPing}坪` : ""}
                    </em>
                  </button>
                </li>
              ))}
            </ul>
            {data && data.matched === 0 && (
              <p className="none">
                {criteriaActive(criteria)
                  ? "沒有符合這些條件的物件。"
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
          <div className="detail-pane">
            {selected ? (
              <House item={selected} onBack={() => { window.location.hash = "#/"; }} />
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
  onChange,
  onClear,
}: {
  criteria: Criteria;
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
    <form className="criteria" onSubmit={(event) => event.preventDefault()}>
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

function criteriaActive(criteria: Criteria) {
  return rangeFields.some((field) => String(criteria[field.min]).trim() || String(criteria[field.max]).trim())
    || criteria.rooms.length > 0
    || criteria.kinds.length > 0
    || criteria.shapes.length > 0
    || criteria.parking;
}

function House({ item, onBack }: { item: Listing; onBack: () => void }) {
  const rows = [
    { label: "地區", value: `${item.city}${item.district}` },
    { label: "地址", value: item.address },
    { label: "總價", value: money(item.price) },
    { label: "屋齡", value: item.age != null ? `${item.age} 年` : "" },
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
  return <img className="photo" alt="" src={src} referrerPolicy="no-referrer" />;
}

function Gallery({ item }: { item: Listing }) {
  const initial = item.photos?.length ? item.photos : item.cover ? [item.cover] : [];
  const [photos, setPhotos] = useState(initial);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const first = item.photos?.length ? item.photos : item.cover ? [item.cover] : [];
    setPhotos(first);
    setIndex(0);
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
  }, [item.id, item.cover, item.caseNo, item.photos]);
  if (!photos.length) return <p className="photo empty">沒有照片</p>;
  return (
    <div className="gallery">
      <img className="hero" alt="" src={photos[index]} referrerPolicy="no-referrer" />
      {photos.length > 1 && (
        <div className="thumbs" role="group" aria-label="照片">
          {photos.map((url, photoIndex) => (
            <button
              key={url}
              type="button"
              className={photoIndex === index ? "on" : ""}
              onClick={() => setIndex(photoIndex)}
            >
              <img alt="" src={url} referrerPolicy="no-referrer" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function readHouseId(hash: string) {
  const path = hash.replace(/^#/, "");
  if (!path.startsWith("/house/")) return "";
  return decodeURIComponent(path.slice("/house/".length));
}
