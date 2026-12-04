import test from "node:test";
import assert from "node:assert/strict";
import { findSalaryRule, storeServiceCommission, tierRate } from "../lib/payrollRules";

test("シェルバレーの技術売上の段階で率が決まる", () => {
  const rule = findSalaryRule("長橋 美希", "shell-valley")!;
  const tiers = rule.storeServiceTiers!;
  assert.equal(tierRate(709_999, tiers), 0);
  assert.equal(tierRate(710_000, tiers), 2);
  assert.equal(tierRate(809_999, tiers), 2);
  assert.equal(tierRate(810_000, tiers), 5);
  assert.equal(tierRate(909_999, tiers), 5);
  assert.equal(tierRate(910_000, tiers), 7);
  assert.equal(tierRate(1_009_999, tiers), 7);
  assert.equal(tierRate(1_010_000, tiers), 10);
  assert.equal(tierRate(1_109_999, tiers), 10);
  assert.equal(tierRate(1_110_000, tiers), 13);
  assert.equal(tierRate(2_000_000, tiers), 13);
});

test("技術歩合は売上全体×率（円未満切り捨て）", () => {
  const tiers = findSalaryRule("長橋美希", "shell-valley")!.storeServiceTiers!;
  assert.deepEqual(storeServiceCommission(850_000, tiers), { rate: 5, amount: 42_500 });
  assert.deepEqual(storeServiceCommission(700_000, tiers), { rate: 0, amount: 0 });
  assert.deepEqual(storeServiceCommission(1_234_567, tiers), { rate: 13, amount: 160_493 });
});

test("各スタッフの基本給と照合（名前の空白は無視、店舗指定は照合）", () => {
  assert.equal(findSalaryRule("長橋美希", "shell-valley")?.baseSalary, 280_000);
  assert.equal(findSalaryRule("長橋美希", "lien"), undefined);
  assert.equal(findSalaryRule("吉田　麻也", "lien")?.baseSalary, 108_000);
  assert.equal(findSalaryRule("吉田麻也", "lien")?.storeServiceTiers, undefined);
  assert.equal(findSalaryRule("貝谷奈々", "chura-re")?.baseSalary, 108_000);
  assert.equal(findSalaryRule("登録のないスタッフ", "lien"), undefined);
});
