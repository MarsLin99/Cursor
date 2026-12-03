import assert from "node:assert/strict";
import test from "node:test";
import { absorb, collapseGroup, finishCity, matchesFilters, mergeCatalog, parseFnpHtml, sortListings } from "./engine.mjs";
import { mapSaleHouse, mergePhotos, photosFromAlbum, safePhoto } from "./sale591.mjs";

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
    mainarea: 8.2,
    room: "2房1廳1衛",
    floor: "4F/5F",
    kind_name: "住宅",
    shape_name: "電梯大樓",
    houseage: 6,
    showhouseage: "6年",
    has_carport: 1,
    type: "2",
  }, new Date("2026-12-03T00:00:00Z"));
  assert.equal(item.price, 17880000);
  assert.equal(item.address, "台北市內湖區民權東路六段123巷");
  assert.equal(item.layout, "2房1廳1衛");
  assert.equal(item.trade, "中古屋");
  assert.equal(item.areaText, "12.63 坪");
  assert.equal(item.age, 6);
  assert.equal(item.buildYear, 109);
  assert.equal(item.ping, 12.63);
  assert.equal(item.mainPing, 8.2);
  assert.equal(item.landPing, null);
  assert.equal(item.rooms, 2);
  assert.equal(item.floorFrom, 4);
  assert.equal(item.shape, "電梯大樓");
  assert.equal(item.parking, true);
});

test("整頁轉換不會把序號當成日期", () => {
  const row = {
    houseid: 1,
    region_name: "台北市",
    section_name: "大安區",
    address: "仁愛路",
    price: 1000,
    area: 20,
    kind_name: "住宅",
    houseage: 3,
    showhouseage: "3年",
    room: "2房",
    floor: "2F/5F",
    type: "2",
  };
  const items = [row, row].map(mapSaleHouse);
  assert.equal(items[1].age, 3);
  assert.equal(typeof items[1].buildYear, "number");
});

test("只收下 591 的圖片網址，相簿不會被封面小圖蓋掉", () => {
  const item = mapSaleHouse({
    houseid: 1,
    title: "有照片",
    region_name: "台北市",
    section_name: "大安區",
    address: "仁愛路",
    price: 1000,
    area: 20,
    kind_name: "住宅",
    type: "2",
    photo_url: "https://img1.591.com.tw/house/2026/08/17/1.jpg!400x300.jpg",
    photoNum: 8,
  });
  assert.match(item.cover, /^https:\/\/img1\.591\.com\.tw\//);
  assert.equal(item.photoCount, 8);
  assert.equal(safePhoto("https://evil.example/a.jpg"), "");
  assert.equal(safePhoto("http://img1.591.com.tw/a.jpg"), "");
  const album = photosFromAlbum({
    data: {
      list: [{
        items: [
          { photo: "https://img1.591.com.tw/house/a.jpg!1000x.water2.jpg", thumbPhoto: "https://img2.591.com.tw/house/a.jpg!400x300.water2.jpg", isCover: 1 },
          { photo: "https://img1.591.com.tw/house/b.jpg!1000x.water2.jpg" },
        ],
      }],
    },
  });
  assert.equal(album.photos.length, 2);
  const merged = mergePhotos(album.photos, ["https://img1.591.com.tw/house/a.jpg!400x300.jpg"]);
  assert.equal(merged.length, 2);
  assert.match(merged[0], /1000x/);
});

test("土地的坪數記成地坪，沒有屋齡", () => {
  const item = mapSaleHouse({
    houseid: 9,
    title: "建地",
    region_name: "新北市",
    section_name: "瑞芳區",
    address: "建基路",
    price: 1380,
    area: 76.01,
    mainarea: 0,
    kind_name: "土地",
    houseage: 0,
    showhouseage: "-",
    layout_origin: "建地",
    floor: "",
    room: "",
    type: "2",
  });
  assert.equal(item.trade, "土地");
  assert.equal(item.landPing, 76.01);
  assert.equal(item.age, null);
  assert.equal(item.landUse, "建地");
});

test("篩選可以同時限制屋齡、坪數、地坪、房數和樓層", () => {
  const house = {
    price: 15000000,
    age: 8,
    buildYear: 107,
    ping: 32,
    mainPing: 18,
    landPing: null,
    rooms: 3,
    floorFrom: 6,
    floorTo: 6,
    kind: "住宅",
    shape: "電梯大樓",
    parking: true,
  };
  const land = { ...house, kind: "土地", shape: "", age: null, buildYear: null, ping: 80, landPing: 80, rooms: null, floorFrom: null, floorTo: null, parking: false };
  assert.equal(matchesFilters(house, { ageMin: 5, ageMax: 10, pingMin: 30, pingMax: 40, rooms: ["3"], shapes: ["電梯大樓"] }), true);
  assert.equal(matchesFilters(house, { ageMax: 5 }), false);
  assert.equal(matchesFilters(house, { yearMin: 2020 }), false);
  assert.equal(matchesFilters(house, { yearMin: 100, yearMax: 110 }), true);
  assert.equal(matchesFilters(land, { landMin: 50, kinds: ["土地"] }), true);
  assert.equal(matchesFilters(house, { landMin: 50 }), false);
  assert.equal(matchesFilters(house, { rooms: ["4+"] }), false);
  assert.equal(matchesFilters({ ...house, rooms: 5 }, { rooms: ["4+"] }), true);
  assert.equal(matchesFilters(house, { floorMin: 8 }), false);
});

test("補上原本沒有的屋齡，不算成異動", () => {
  const first = absorb([], [base], "t1");
  const next = absorb(first.listings, [{ ...base, age: 6, ping: 20 }], "t2");
  assert.equal(next.listings.length, 1);
  assert.equal(next.listings[0].age, 6);
  assert.equal(next.listings[0].change, "same");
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

test("未滿一年不要記成 0 年，並收下單價和社區", () => {
  const item = mapSaleHouse({
    houseid: 7,
    title: "新屋",
    region_name: "台北市",
    section_name: "內湖區",
    address: "民權東路",
    price: 1788,
    area: 12.63,
    unitprice: 141.57,
    kind_name: "住宅",
    houseage: 0,
    showhouseage: "10個月",
    room: "2房1廳1衛",
    community_name: "聖騎仕",
    tag: ["近捷運"],
    type: "2",
  });
  assert.equal(item.age, 0);
  assert.equal(item.ageText, "10個月");
  assert.equal(item.unitWan, 141.57);
  assert.equal(item.community, "聖騎仕");
  assert.deepEqual(item.tags, ["近捷運"]);
  assert.equal(matchesFilters(item, { unitMax: 150 }), true);
  assert.equal(matchesFilters(item, { unitMax: 100 }), false);
});

test("排序把沒有價錢的放最後", () => {
  const rows = [
    { address: "乙", price: 300, postedAt: 1 },
    { address: "甲", price: null, postedAt: 9 },
    { address: "丙", price: 100, postedAt: 2 },
  ];
  assert.deepEqual(sortListings(rows, "price-asc").map((item) => item.address), ["丙", "乙", "甲"]);
  assert.deepEqual(sortListings(rows, "new").map((item) => item.address), ["甲", "丙", "乙"]);
});
