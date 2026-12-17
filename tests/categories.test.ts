import assert from "node:assert/strict";
import test from "node:test";
import { categoriesForStoreKind, isProductOnlyVisit, joinVisitCategories, parseVisitCategories, serviceTotalsByCategory, toggleVisitCategory, visitCategoryLabel } from "../lib/categories";
import { buildKarteWhere } from "../lib/karteFilters";

const visit = (v: object) => ({ category: null, menuName: "施術", amount: 0, pointAmount: null, productAmount: null, ...v });

test("分類は2つまで。3つ目は追加されず、もう一度押すと外れる", () => {
  assert.deepEqual(toggleVisitCategory([], "縮毛矯正"), ["縮毛矯正"]);
  assert.deepEqual(toggleVisitCategory(["縮毛矯正"], "カラー"), ["縮毛矯正", "カラー"]);
  assert.deepEqual(toggleVisitCategory(["縮毛矯正", "カラー"], "カット"), ["縮毛矯正", "カラー"]);
  assert.deepEqual(toggleVisitCategory(["縮毛矯正", "カラー"], "縮毛矯正"), ["カラー"]);
});

test("保存形式：2つは「／」でつなぎ、これまでの1つだけの分類もそのまま読める", () => {
  assert.equal(joinVisitCategories(["縮毛矯正", "カラー"]), "縮毛矯正／カラー");
  assert.deepEqual(parseVisitCategories("縮毛矯正／カラー"), ["縮毛矯正", "カラー"]);
  assert.deepEqual(parseVisitCategories("カラー"), ["カラー"]);
  assert.deepEqual(parseVisitCategories(null), []);
  assert.equal(joinVisitCategories(["カラー／カラー／カット／パーマ"]), "カラー／カット");
});

test("集計：2つの分類は半分ずつで、合計は技術売上と一致する", () => {
  const totals = serviceTotalsByCategory([
    visit({ category: "縮毛矯正／カラー", amount: 20001, pointAmount: 1000 }),
    visit({ category: "カラー", amount: 5000 }),
    visit({ amount: 3000 }),
  ]);
  assert.equal(totals.get("縮毛矯正"), 10501);
  assert.equal(totals.get("カラー"), 15500);
  assert.equal(totals.get("未分類"), 3000);
  assert.equal([...totals.values()].reduce((a, b) => a + b, 0), 29001);
});

test("店販だけの来店は「店販」で、未分類に入らない", () => {
  const product = visit({ menuName: "", productAmount: 3000 });
  assert.equal(isProductOnlyVisit(product), true);
  assert.equal(visitCategoryLabel(product), "店販");
  assert.equal(serviceTotalsByCategory([product]).size, 0);
  const both = visit({ amount: 5000, productAmount: 3000 });
  assert.equal(visitCategoryLabel(both), "店販");
  assert.equal(visitCategoryLabel({ ...both, category: "縮毛矯正／カラー" }), "縮毛矯正・カラー・店販");
  assert.equal(visitCategoryLabel(visit({ amount: 5000 })), "");
  assert.equal(serviceTotalsByCategory([both]).get("未分類"), 5000);
  assert.equal(visitCategoryLabel(visit({ category: "縮毛矯正／カラー" })), "縮毛矯正・カラー");
});

test("カルテ検索：店販は商品を買った来店を探す", () => {
  assert.deepEqual(buildKarteWhere({ category: "product" }, "store-a").where.visits?.some, { storeId: "store-a", productAmount: { gt: 0 } });
});

test("リアンのヘアカラーは美容室と同じ「カラー」に統一し、以前の登録分もまとめる", () => {
  assert.ok(categoriesForStoreKind("LASH").includes("カラー"));
  assert.ok(!categoriesForStoreKind("LASH").includes("ヘアカラー"));
  const totals = serviceTotalsByCategory([visit({ category: "ヘアカラー", amount: 6000 }), visit({ category: "カラー", amount: 5000 })]);
  assert.deepEqual([...totals], [["カラー", 11000]]);
  assert.equal(visitCategoryLabel(visit({ category: "ヘアカラー" })), "カラー");
  assert.deepEqual(
    buildKarteWhere({ category: "ヘアカラー" }, "lien").where,
    buildKarteWhere({ category: "カラー" }, "lien").where,
  );
});
