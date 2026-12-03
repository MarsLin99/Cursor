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
  areaSqm: number | null;
  share: string;
  zone: string;
  price: number | null;
  saleDate: string;
  caseNo: string;
  sources: { id: string; name: string }[];
  change: Change;
  diffNote: string;
  diffs: { label: string; before: string; after: string }[];
};

type Report = { id: string; name: string; ok: boolean; count: number; message: string };

type Payload = {
  updatedLabel: string;
  nextLabel: string;
  running: boolean;
  error: string;
  reports: Report[];
  total: number;
  counts: { new: number; price: number; other: number };
  items: Listing[];
  page: number;
  pages: number;
  matched: number;
};

const filters: { id: string; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "new", label: "新增" },
  { id: "price", label: "價錢異動" },
  { id: "other", label: "其他異動" },
];

const changeLabel: Record<Change, string> = {
  new: "新增",
  price: "價錢異動",
  other: "其他異動",
  same: "無異動",
};

function money(value: number | null) {
  if (value == null) return "未填";
  return `${Math.round(value).toLocaleString("zh-Hant-TW")} 元`;
}

function ping(areaText: string) {
  const parts = areaText.split("、").map((part) => part.match(/[\d.]+/));
  const total = parts.reduce((sum, match) => sum + (match ? Number(match[0]) : 0), 0);
  if (!total) return "";
  const label = parts.length > 1 ? "合計約" : "約";
  return `，${label} ${(total / 3.305785).toFixed(2)} 坪`;
}

export function Listings() {
  const [change, setChange] = useState("all");
  const [query, setQuery] = useState("");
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
    let stop = false;
    let timer = 0;
    async function load() {
      try {
        const params = new URLSearchParams({ change, q: query, page: String(page) });
        const response = await fetch(`/api/listings?${params}`);
        if (!response.ok) throw new Error(String(response.status));
        const body = (await response.json()) as Payload;
        if (stop) return;
        setData(body);
        setFailed("");
        if (body.running) timer = window.setTimeout(() => void load(), 2000);
      } catch {
        if (!stop) setFailed("物件服務沒有回應。");
      }
    }
    void load();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [change, query, page]);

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
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as Listing;
      })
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

  const selected = detail;

  async function syncNow() {
    setFailed("");
    const response = await fetch("/api/sync", { method: "POST" });
    if (!response.ok && response.status !== 409) {
      setFailed("這一輪更新沒有完成。");
      return;
    }
    setPage(1);
    const params = new URLSearchParams({ change, q: query, page: "1" });
    const body = (await (await fetch(`/api/listings?${params}`)).json()) as Payload;
    setData(body);
  }

  return (
    <section className="listings">
      <p className="lede">
        每天 00:00（台北時間）把抓得到的公開清單寫進本冊。同一物件若上一輪就有，只標出差異並換成新的，舊的整筆不留。重複的只留一筆。
      </p>
      <div className="sync-bar">
        <p>
          上一輪：{data?.updatedLabel ?? "讀取中"}。下一輪：{data?.nextLabel ?? "—" }。
          {data ? ` 冊上 ${data.total} 筆，其中新增 ${data.counts.new}、價錢異動 ${data.counts.price}。` : ""}
        </p>
        <button type="button" onClick={() => void syncNow()} disabled={data?.running}>
          {data?.running ? "更新中" : "立刻更新"}
        </button>
      </div>
      {failed && <p className="none">{failed}</p>}
      {data?.error && <p className="none">{data.error}</p>}

      <div className={selected ? "layout has-item" : "layout"}>
        <div className="list-pane">
          <label className="search">
            <span>搜尋物件</span>
            <input
              value={query}
              placeholder="地址、案號、縣市"
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
            />
          </label>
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
              </button>
            ))}
          </div>
          <p className="count">{data ? `${data.matched} 筆符合` : "讀取中"}</p>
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
                  <span className={`change change-${item.change}`}>{changeLabel[item.change]}</span>
                  <strong>{item.address}</strong>
                  <em>
                    {item.trade} · {money(item.price)}
                    {item.district ? ` · ${item.city}${item.district}` : ""}
                  </em>
                </button>
              </li>
            ))}
          </ul>
          {data && data.matched === 0 && <p className="none">這個篩選目前沒有物件。</p>}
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
              <summary>這一輪各櫃台</summary>
              <ul>
                {data.reports.map((report) => (
                  <li key={report.id}>
                    <strong>{report.name}</strong>
                    <span>{report.ok ? `寫入 ${report.count} 筆。` : ""}{report.message}</span>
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
              <p>點開之後留在本站。欄位是厝冊自己的格式，不會改開到別的網站。</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function House({ item, onBack }: { item: Listing; onBack: () => void }) {
  const rows: { label: string; value: string }[] = [
    { label: "異動", value: changeLabel[item.change] },
    { label: "交易型態", value: item.trade },
    { label: "標示", value: item.address },
    { label: "縣市", value: `${item.city}${item.district}` || "未填" },
    { label: "面積", value: item.areaText ? `${item.areaText}${ping(item.areaText)}` : "未填" },
    { label: "持分", value: item.share || "未填" },
    { label: "使用分區", value: item.zone || "未填" },
    { label: "總價", value: money(item.price) },
    { label: "開標或基準日", value: item.saleDate || "未填" },
    { label: "案號", value: item.caseNo || "未填" },
    { label: "來源", value: item.sources.map((source) => source.name).join("、") },
    { label: "差異說明", value: item.diffNote || "這一輪沒有需要說明的差異。" },
  ];
  return (
    <article className="dossier">
      <button type="button" className="back" onClick={onBack}>
        返回列表
      </button>
      <span className={`change change-${item.change}`}>{changeLabel[item.change]}</span>
      <h2>{item.address}</h2>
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

function readHouseId(hash: string) {
  const path = hash.replace(/^#/, "");
  if (!path.startsWith("/house/")) return "";
  return decodeURIComponent(path.slice("/house/".length));
}
