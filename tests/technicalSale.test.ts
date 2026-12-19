import test from "node:test";
import assert from "node:assert/strict";
import { checkTechnicalSale } from "../lib/technicalSale";
import { visitServiceTotal, visitTotal } from "../lib/analytics";

test("全額ポイント払い（ポイント以外0円）も技術売上として保存できる", () => {
  const result = checkTechnicalSale({ menuName: "カット", amount: 0, pointAmount: 5000 });
  assert.deepEqual(result, { ok: true, hasTechnical: true, amount: 0 });
  const visit = { amount: 0, pointAmount: 5000, productAmount: null };
  assert.equal(visitServiceTotal(visit), 5000);
  assert.equal(visitTotal(visit), 5000);
});

test("通常の技術売上と、ポイント併用はそのまま保存する", () => {
  assert.deepEqual(checkTechnicalSale({ menuName: "カラー", amount: 8000 }), { ok: true, hasTechnical: true, amount: 8000 });
  assert.deepEqual(checkTechnicalSale({ menuName: "カラー", amount: 6000, pointAmount: 2000 }), { ok: true, hasTechnical: true, amount: 6000 });
});

test("家族割などの0円施術は、0と入力されていれば保存できる", () => {
  assert.deepEqual(checkTechnicalSale({ menuName: "家族割カット", amount: 0 }), { ok: true, hasTechnical: true, amount: 0 });
});

test("メニューがあって金額が空欄なら入れ忘れとして止める（ポイントがあれば保存できる）", () => {
  assert.deepEqual(checkTechnicalSale({ menuName: "カット", amount: undefined }), { ok: false, error: "missingAmount" });
  assert.deepEqual(checkTechnicalSale({ menuName: "カット", amount: undefined, pointAmount: 3000 }), { ok: true, hasTechnical: true, amount: 0 });
  assert.deepEqual(checkTechnicalSale({ menuName: "", amount: undefined }), { ok: true, hasTechnical: false, amount: 0 });
  assert.deepEqual(checkTechnicalSale({ menuName: "カット", amount: -1 }), { ok: false, error: "invalidAmount" });
});

test("ポイントだけでメニュー名がない場合はメニュー名を求める", () => {
  assert.deepEqual(checkTechnicalSale({ menuName: "", amount: 0, pointAmount: 3000 }), { ok: false, error: "missingMenu" });
});

test("技術売上がない（店販のみ）場合は技術なしとして通す", () => {
  assert.deepEqual(checkTechnicalSale({ menuName: "", amount: 0 }), { ok: true, hasTechnical: false, amount: 0 });
});
