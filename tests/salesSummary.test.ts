import test from "node:test";
import assert from "node:assert/strict";
import { summarizeVisits, visitServiceTotal, visitTotal } from "../lib/analytics";

const customer = (id: string) => ({ id, gender: null });

test("技術売上はポイント込み、売上合計にポイントを二重に足さない", () => {
  const v = { amount: 9000, pointAmount: 1000, productAmount: 2000 };
  assert.equal(visitServiceTotal(v), 10000);
  assert.equal(visitTotal(v), 12000);
  assert.equal(visitServiceTotal({ amount: 5000, pointAmount: null }), 5000);
});

test("リアン2026年11月の表示例と一致する", () => {
  const s = summarizeVisits([
    { amount: 390080, pointAmount: 10100, productAmount: 10550, customer: customer("a") },
  ]);
  assert.equal(s.serviceTotal, 400180);
  assert.equal(s.pointTotal, 10100);
  assert.equal(s.productTotal, 10550);
  assert.equal(s.total, 410730);
  assert.equal(s.total, s.serviceTotal + s.productTotal);
});

test("技術平均・客単価もポイント込みで二重加算しない", () => {
  const s = summarizeVisits([
    { amount: 8000, pointAmount: 2000, productAmount: 0, customer: customer("a") },
    { amount: 6000, pointAmount: null, productAmount: 4000, customer: customer("a") },
  ]);
  assert.equal(s.serviceTotal, 16000);
  assert.equal(s.serviceAvg, 8000);
  assert.equal(s.total, 20000);
  assert.equal(s.customerCount, 1);
  assert.equal(s.avgPerCustomer, 20000);
});

test("来店1件あたりの客単価：技術のみと総額", () => {
  const s = summarizeVisits([
    { amount: 8000, pointAmount: 2000, productAmount: 0, customer: customer("a") },
    { amount: 6000, pointAmount: null, productAmount: 3000, customer: customer("a") },
    { amount: 0, pointAmount: null, productAmount: 2000, customer: customer("b") },
  ]);
  assert.equal(s.serviceAvg, 16000 / 3);
  assert.equal(s.totalAvg, 7000);
  assert.ok(s.totalAvg >= s.serviceAvg);
  assert.equal(summarizeVisits([]).totalAvg, 0);
});

test("空データは0", () => {
  const s = summarizeVisits([]);
  assert.equal(s.serviceTotal, 0);
  assert.equal(s.total, 0);
  assert.equal(s.serviceAvg, 0);
  assert.equal(s.avgPerCustomer, 0);
});

test("月次まとめの技術売上内訳（リアン11月の例）", () => {
  const s = summarizeVisits([
    { amount: 390080, pointAmount: 10100, productAmount: 10550, paymentMethod: "cash", customer: customer("a") },
  ]);
  assert.equal(s.breakdown.service.cash + s.breakdown.service.credit + s.breakdown.service.point, s.serviceTotal);
  assert.equal(s.breakdown.service.point, 10100);
  assert.equal(s.breakdown.total, s.total);
});
