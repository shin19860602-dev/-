import test from "node:test";
import assert from "node:assert/strict";
import { paymentTotals, salesBreakdown } from "../lib/paymentTotals";

test("現金・カードは技術と店販を合算し、ポイントを含めない", () => {
  const rows = [
    { amount: 16000, productAmount: 2000, pointAmount: 800, paymentMethod: "cash" },
    { amount: 5000, productAmount: 3000, pointAmount: 100, paymentMethod: "credit" },
    { amount: 400, productAmount: null, pointAmount: 0, paymentMethod: null },
  ];
  assert.deepEqual(paymentTotals(rows), { cash: 18000, credit: 8000, unknown: 400 });
  assert.deepEqual(paymentTotals([]), { cash: 0, credit: 0, unknown: 0 });
});

test("技術売上＝現金＋クレジット＋ポイント、商品売上＝現金＋クレジット", () => {
  const b = salesBreakdown([
    { amount: 390080, pointAmount: 10100, productAmount: 10550, paymentMethod: "cash" },
    { amount: 5000, pointAmount: 500, productAmount: 2000, paymentMethod: "credit" },
    { amount: 300, pointAmount: null, productAmount: null, paymentMethod: null },
  ]);
  assert.deepEqual(b.service, { cash: 390080, credit: 5000, point: 10600, unknown: 300, total: 405980 });
  assert.deepEqual(b.product, { cash: 10550, credit: 2000, unknown: 0, total: 12550 });
  assert.equal(b.total, 418530);
  assert.equal(salesBreakdown([]).total, 0);
});
