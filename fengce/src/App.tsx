import { useEffect, useMemo, useState } from "react";
import {
  categories,
  categoryOf,
  desks,
  deskOf,
  fieldGuide,
  records,
  transactionTypes,
  type Desk,
  type RecordItem,
} from "./data";
import { HouseCompare, Listings, houseCompareIds } from "./Listings";

type View = "listings" | "browse" | "types" | "compare" | "channels";

const builtOn = "2026年12月3日";

function parseHash(hash: string): { view: View; itemId?: string } {
  const path = hash.replace(/^#/, "") || "/";
  if (path.startsWith("/types")) return { view: "types" };
  if (path.startsWith("/channel-compare")) return { view: "channels" };
  if (path.startsWith("/compare")) return { view: "compare" };
  if (path.startsWith("/channels")) return { view: "browse" };
  if (path.startsWith("/item/")) {
    return { view: "browse", itemId: decodeURIComponent(path.slice("/item/".length)) };
  }
  return { view: "listings" };
}

function go(hash: string) {
  if (window.location.hash !== hash) {
    window.location.hash = hash;
  }
}

export function App() {
  const [hash, setHash] = useState(() => window.location.hash);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("all");
  const [desk, setDesk] = useState<Desk | "all">("all");
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [houseCompareCount, setHouseCompareCount] = useState(() => houseCompareIds().length);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    const onLists = () => setHouseCompareCount(houseCompareIds().length);
    window.addEventListener("hashchange", onHash);
    window.addEventListener("fengce-lists", onLists);
    window.addEventListener("storage", onLists);
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("fengce-lists", onLists);
      window.removeEventListener("storage", onLists);
    };
  }, []);

  const route = parseHash(hash);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return records.filter((item) => {
      if (category !== "all" && item.category !== category) return false;
      if (desk !== "all" && deskOf(item.category) !== desk) return false;
      if (!q) return true;
      const haystack = [
        item.name,
        item.summary,
        item.tags.join(" "),
        categoryOf(item.category).label,
        ...fieldGuide.map((field) => item[field.key]),
      ]
        .join("\n")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [query, category, desk]);

  const selected = useMemo(() => {
    if (route.itemId) {
      return records.find((item) => item.id === route.itemId) ?? null;
    }
    return null;
  }, [route.itemId]);

  const compareItems = compareIds
    .map((id) => records.find((item) => item.id === id))
    .filter((item): item is RecordItem => Boolean(item));

  function toggleCompare(id: string) {
    setCompareIds((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      if (current.length >= 3) return current;
      return [...current, id];
    });
  }

  return (
    <div className="page">
      <header className="top">
        <div className="brand-block">
          <button className="brand" onClick={() => go("#/")} type="button">
            <span className="seal" aria-hidden="true">
              冊
            </span>
            <span>
              <strong>厝冊</strong>
              <small>先選縣市，再看房子</small>
            </span>
          </button>
        </div>
        <nav className="nav" aria-label="主要">
          <button
            type="button"
            className={route.view === "listings" ? "nav-on" : ""}
            onClick={() => go("#/")}
          >
            物件
          </button>
          <button
            type="button"
            className={route.view === "browse" ? "nav-on" : ""}
            onClick={() => go("#/channels")}
          >
            管道
          </button>
          <button
            type="button"
            className={route.view === "types" ? "nav-on" : ""}
            onClick={() => go("#/types")}
          >
            交易型態
          </button>
          <button
            type="button"
            className={route.view === "compare" ? "nav-on" : ""}
            onClick={() => go("#/compare")}
          >
            比較{houseCompareCount > 0 ? ` ${houseCompareCount}` : ""}
          </button>
        </nav>
      </header>

      {route.view === "listings" && <Listings />}

      {route.view === "browse" && (
        <p className="lede">
          本冊收錄 {records.length} 筆管道，建檔日 {builtOn}。每一筆用同一套欄位寫在本站，點開不會前往其他網站。
        </p>
      )}

      {route.view === "browse" && (
        <Browse
          filtered={filtered}
          selected={selected}
          query={query}
          category={category}
          desk={desk}
          compareIds={compareIds}
          copied={copied}
          onQuery={setQuery}
          onCategory={setCategory}
          onDesk={setDesk}
          onOpen={(id) => go(`#/item/${id}`)}
          onCompare={toggleCompare}
          onCopy={async (text) => {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
          }}
        />
      )}

      {route.view === "types" && <Types />}

      {route.view === "compare" && <HouseCompare />}

      {route.view === "channels" && (
        <Compare
          items={compareItems}
          onOpen={(id) => go(`#/item/${id}`)}
          onRemove={toggleCompare}
          onClear={() => setCompareIds([])}
        />
      )}

      <footer className="foot">
        <p>
          物件頁先選縣市，再選區。點開任何一筆都留在本站，不會跳去別的網站。
        </p>
      </footer>
    </div>
  );
}

function Browse({
  filtered,
  selected,
  query,
  category,
  desk,
  compareIds,
  copied,
  onQuery,
  onCategory,
  onDesk,
  onOpen,
  onCompare,
  onCopy,
}: {
  filtered: RecordItem[];
  selected: RecordItem | null;
  query: string;
  category: string;
  desk: Desk | "all";
  compareIds: string[];
  copied: boolean;
  onQuery: (value: string) => void;
  onCategory: (value: string) => void;
  onDesk: (value: Desk | "all") => void;
  onOpen: (id: string) => void;
  onCompare: (id: string) => void;
  onCopy: (text: string) => void;
}) {
  return (
    <div className={selected ? "layout has-item" : "layout"}>
      <section className="list-pane" aria-label="管道列表">
        <label className="search">
          <span>搜尋</span>
          <input
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder="名稱、經營者、交易方式"
          />
        </label>
        <div className="filters" role="group" aria-label="櫃台">
          {desks.map((item) => (
            <button
              key={item.id}
              type="button"
              className={desk === item.id ? "chip on" : "chip"}
              onClick={() => onDesk(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="filters" role="group" aria-label="類別">
          <button
            type="button"
            className={category === "all" ? "chip on" : "chip"}
            onClick={() => onCategory("all")}
          >
            全部類別
          </button>
          {categories.map((item) => (
            <button
              key={item.id}
              type="button"
              className={category === item.id ? "chip on" : "chip"}
              onClick={() => onCategory(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <p className="count">
          {filtered.length} 筆符合
        </p>
        <div className="groups">
          {categories.map((group) => {
            const items = filtered.filter((item) => item.category === group.id);
            if (items.length === 0) return null;
            return (
              <section key={group.id} className="group">
                <h2>{group.label}</h2>
                <ul>
                  {items.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        className={selected?.id === item.id ? "card current" : "card"}
                        onClick={() => onOpen(item.id)}
                      >
                        <span className={`mark mark-${item.category}`}>{group.label}</span>
                        <strong>{item.name}</strong>
                        <em>{item.summary}</em>
                        <span className="tags">
                          {item.tags.map((tag) => (
                            <i key={tag}>{tag}</i>
                          ))}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {filtered.length === 0 && <p className="none">沒有符合的管道。換一個詞，或清掉類別。</p>}
        </div>
      </section>
      <section className="detail-pane" aria-live="polite">
        {selected ? (
          <Detail
            item={selected}
            compared={compareIds.includes(selected.id)}
            compareFull={compareIds.length >= 3 && !compareIds.includes(selected.id)}
            copied={copied}
            onBack={() => go("#/")}
            onCompare={() => onCompare(selected.id)}
            onCopy={onCopy}
          />
        ) : (
          <div className="placeholder">
            <h2>選一筆管道</h2>
            <p>左邊每一張卡片都會在這裡展開成同一套欄位：經營者、資料歸屬、看屋、點交、資金與核對事項。</p>
          </div>
        )}
      </section>
    </div>
  );
}

function Detail({
  item,
  compared,
  compareFull,
  copied,
  onBack,
  onCompare,
  onCopy,
}: {
  item: RecordItem;
  compared: boolean;
  compareFull: boolean;
  copied: boolean;
  onBack: () => void;
  onCompare: () => void;
  onCopy: (text: string) => void;
}) {
  const category = categoryOf(item.category);
  const urlIsLink = item.url.startsWith("http");
  return (
    <article className="dossier">
      <div className="dossier-head">
        <button type="button" className="back" onClick={onBack}>
          返回列表
        </button>
        <span className={`mark mark-${item.category}`}>{category.label}</span>
        <h2>{item.name}</h2>
        <p>{item.summary}</p>
        <div className="dossier-actions">
          <button type="button" onClick={onCompare} disabled={compareFull}>
            {compared ? "移出管道比較" : compareFull ? "管道比較已滿三筆" : "加入管道比較"}
          </button>
          <button type="button" onClick={() => go("#/channel-compare")}>
            看管道比較
          </button>
        </div>
      </div>
      <dl className="spec">
        {fieldGuide.map((field) => (
          <div key={field.key}>
            <dt>
              {field.label}
              <small>{field.meaning}</small>
            </dt>
            <dd>
              {field.key === "url" ? (
                <span className="url-line">
                  <span className="url-text">{item.url}</span>
                  {urlIsLink && (
                    <button type="button" onClick={() => onCopy(item.url)}>
                      {copied ? "已複製" : "複製網址"}
                    </button>
                  )}
                </span>
              ) : (
                item[field.key]
              )}
            </dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

function Types() {
  return (
    <section className="types">
      <header>
        <h2>七種取得房子的方式</h2>
        <p>同一間房子會因為所有權在誰手上，走到完全不同的櫃台。下表是厝冊自己的對照，不是某一家網站的篩選結果。</p>
      </header>
      <div className="table-wrap">
        <table>
          <caption>交易型態對照，建檔日 {builtOn}</caption>
          <thead>
            <tr>
              <th>型態</th>
              <th>所有權在</th>
              <th>誰主辦</th>
              <th>價錢怎麼定</th>
              <th>看屋</th>
              <th>點交</th>
              <th>資金</th>
            </tr>
          </thead>
          <tbody>
            {transactionTypes.map((row) => (
              <tr key={row.name}>
                <th scope="row">{row.name}</th>
                <td>{row.owner}</td>
                <td>{row.host}</td>
                <td>{row.price}</td>
                <td>{row.viewing}</td>
                <td>{row.handover}</td>
                <td>{row.funds}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ol className="format-list">
        {fieldGuide.map((field) => (
          <li key={field.key}>
            <strong>{field.label}</strong>
            <span>{field.meaning}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Compare({
  items,
  onOpen,
  onRemove,
  onClear,
}: {
  items: RecordItem[];
  onOpen: (id: string) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
}) {
  return (
    <section className="compare">
      <header>
        <h2>比較管道</h2>
        <p>最多三筆。這頁比的是買賣管道，不是房子。房子請用上方的比較。</p>
        {items.length > 0 && (
          <button type="button" onClick={onClear}>
            清空比較
          </button>
        )}
      </header>
      {items.length < 2 ? (
        <p className="none">
          {items.length === 0
            ? "到管道頁把兩筆加入比較。"
            : "再加一筆，就能並排。"}
        </p>
      ) : (
        <div className="table-wrap">
          <table>
            <caption>已選管道的欄位對照</caption>
            <thead>
              <tr>
                <th>欄位</th>
                {items.map((item) => (
                  <th key={item.id} scope="col">
                    <button type="button" className="text-button" onClick={() => onOpen(item.id)}>
                      {item.name}
                    </button>
                    <button type="button" className="tiny" onClick={() => onRemove(item.id)}>
                      移出
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {fieldGuide.map((field) => (
                <tr key={field.key}>
                  <th scope="row">{field.label}</th>
                  {items.map((item) => (
                    <td key={item.id}>{item[field.key]}</td>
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
