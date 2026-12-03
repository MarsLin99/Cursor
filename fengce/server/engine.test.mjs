import assert from "node:assert/strict";
import test from "node:test";
import { absorb, collapseGroup, finishCity, mergeCatalog, parseFnpHtml } from "./engine.mjs";
import { mapSaleHouse } from "./sale591.mjs";

const base = {
  sourceId: "fnp",
  sourceName: "財政部國有財產署標售",
  caseNo: "115-74-1",
  trade: "標售",
  address: "新北市中和區錦和段0728-0001地號",
  city: "新北市",
  district: "中和區",
  areaSqm: 62.4,
  areaText: "62.40(持分1/1)",
  share: "持分1/1",
  zone: "住宅區",
  price: 15595632,
  saleDate: "115年12月17日",
  title: "新北市中和區錦和段0728-0001地號",
};

test("同一輪重複只留一筆，並說明兩邊價錢", () => {
  const other = { ...base, sourceId: "tfasc", sourceName: "台灣金服", price: 14000000, zone: "" };
  const { draft, dupNote } = collapseGroup([base, other]);
  assert.equal(draft.price, 15595632);
  assert.equal(draft.sources.length, 2);
  assert.match(dupNote, /已刪除/);
  assert.match(dupNote, /14,000,000/);
});

test("對得上舊物件就換新的，只留差異說明", () => {
  const first = mergeCatalog([], [base], [{ id: "fnp", ok: true }], "2026-12-03T16:00:00.000Z");
  assert.equal(first.length, 1);
  assert.equal(first[0].change, "new");

  const changed = { ...base, price: 14900000, saleDate: "115年12月20日" };
  const second = mergeCatalog(first, [changed], [{ id: "fnp", ok: true }], "2026-12-04T16:00:00.000Z");
  assert.equal(second.length, 1);
  assert.equal(second[0].price, 14900000);
  assert.equal(second[0].change, "price");
  assert.match(second[0].diffNote, /15,595,632/);
  assert.match(second[0].diffNote, /14,900,000/);
  assert.match(second[0].diffNote, /舊的整筆不保留/);
  assert.equal(JSON.stringify(second[0]).includes("15595632"), false);
});

test("來源這次沒抓到時，不把上一輪整批清掉", () => {
  const first = mergeCatalog([], [base], [{ id: "fnp", ok: true }], "2026-12-03T16:00:00.000Z");
  const second = mergeCatalog(first, [], [{ id: "fnp", ok: false }], "2026-12-04T16:00:00.000Z");
  assert.equal(second.length, 1);
  assert.equal(second[0].price, 15595632);
});

test("來源成功但物件消失時，不保留舊的", () => {
  const first = mergeCatalog([], [base], [{ id: "fnp", ok: true }], "2026-12-03T16:00:00.000Z");
  const second = mergeCatalog(first, [], [{ id: "fnp", ok: true }], "2026-12-04T16:00:00.000Z");
  assert.equal(second.length, 0);
});

test("國產署頁面解析出標示與標底價", () => {
  const html = `
    <div class="message-flex">
      <span class="title-message">年度</span>
      <p class="form-height">115</p>
      <span class="title-message">批號</span>
      <p class="form-height">74</p>
      <span class="title-message">標號</span>
      <p class="form-height">1</p>
      <p class="title-message">不動產標示</p>
      <p>新北市中和區錦和段0728-0001地號</p>
      <p class="title-message">面積(平方公尺)</p>
      <p>62.40(持分1/1)</p>
      <p class="title-message">使用分區或使用地類別(僅供參考)</p>
      <p>住宅區</p>
      <p class="title-message">原列標底價(元)</p>
      <p>15,595,632</p>
      <p class="title-message">開標日期</p>
      <p>115年12月17日</p>
    </div>`;
  const items = parseFnpHtml(html);
  assert.equal(items.length, 1);
  assert.equal(items[0].price, 15595632);
  assert.equal(items[0].city, "新北市");
  assert.equal(items[0].district, "中和區");
  assert.equal(items[0].caseNo, "115-74-1");
});

test("591 的萬元要換成元，格局分開記", () => {
  const item = mapSaleHouse({
    houseid: 21273688,
    title: "內湖兩房",
    region_name: "台北市",
    section_name: "內湖區",
    address: "民權東路六段123巷",
    price: 1788,
    area: 12.63,
    room: "2房1廳1衛",
    floor: "4F/5F",
    kind_name: "住宅",
    type: "2",
  });
  assert.equal(item.price, 17880000);
  assert.equal(item.address, "台北市內湖區民權東路六段123巷");
  assert.equal(item.layout, "2房1廳1衛");
  assert.equal(item.trade, "中古屋");
  assert.equal(item.areaText, "12.63 坪");
});

test("逐頁寫入保留其他縣市，寫完才拿掉這個縣市消失的出售物件", () => {
  const taipei = {
    ...base,
    sourceId: "sale591",
    sourceName: "591售屋",
    caseNo: "591-1",
    trade: "中古屋",
    city: "台北市",
    district: "大安區",
    address: "台北市大安區仁愛路",
    title: "仁愛路",
    price: 30000000,
  };
  const kaohsiung = {
    ...taipei,
    caseNo: "591-2",
    city: "高雄市",
    district: "新興區",
    address: "高雄市新興區中山路",
    title: "中山路",
  };
  const first = absorb([], [taipei, kaohsiung], "t1");
  const next = absorb(first.listings, [{ ...taipei, price: 28000000 }], "t2");
  assert.equal(next.listings.length, 2);
  const priced = next.listings.find((item) => item.city === "台北市");
  assert.equal(priced.price, 28000000);
  assert.equal(priced.change, "price");
  assert.match(priced.diffNote, /舊的整筆不保留/);
  const kept = finishCity(next.listings, "sale591", "台北市", [priced.id]);
  assert.equal(kept.length, 2);
  const dropped = finishCity(next.listings, "sale591", "台北市", []);
  assert.deepEqual(dropped.map((item) => item.city), ["高雄市"]);
});
