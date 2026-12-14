import { test } from "node:test";
import assert from "node:assert/strict";
import {
  basicDeduction,
  calcYearEnd,
  earthquakeInsuranceDeduction,
  EMPTY_YEAR_END_INPUT,
  employmentIncome,
  incomeTaxOnTaxable,
  lifeInsuranceDeduction,
  parseYearEndForm,
  parseYearEndInput,
  yearEndSalaryMonths,
} from "../lib/yearEndAdjustment";

test("対象の給料月は前年12月分〜その年11月分（支払日基準）", () => {
  const months = yearEndSalaryMonths(2026);
  assert.equal(months.length, 12);
  assert.equal(months[0], "2025-12");
  assert.equal(months[11], "2026-11");
});

test("給与所得：最低74万円控除と4,000円刻みの表、各区切りでつながる", () => {
  assert.equal(employmentIncome(0), 0);
  assert.equal(employmentIncome(700_000), 0);
  assert.equal(employmentIncome(1_500_000), 760_000);
  assert.equal(employmentIncome(2_200_000), 1_460_000);
  assert.equal(employmentIncome(3_001_999), Math.floor(3_000_000 * 0.7) - 80_000);
  assert.equal(employmentIncome(3_600_000), 2_440_000);
  assert.equal(employmentIncome(4_590_000), Math.floor(4_588_000 * 0.8) - 440_000);
  assert.equal(employmentIncome(6_600_000), 4_840_000);
  assert.equal(employmentIncome(8_500_000), 6_550_000);
  assert.equal(employmentIncome(10_000_000), 8_050_000);
});

test("基礎控除（令和8年分）", () => {
  assert.equal(basicDeduction(1_000_000), 1_040_000);
  assert.equal(basicDeduction(4_890_000), 1_040_000);
  assert.equal(basicDeduction(4_890_001), 670_000);
  assert.equal(basicDeduction(6_550_001), 620_000);
  assert.equal(basicDeduction(30_000_000), 0);
});

test("速算表", () => {
  assert.equal(incomeTaxOnTaxable(0), 0);
  assert.equal(incomeTaxOnTaxable(1_000_000), 50_000);
  assert.equal(incomeTaxOnTaxable(3_000_000), 202_500);
  assert.equal(incomeTaxOnTaxable(5_000_000), 572_500);
});

test("年末調整：控除なしの例", () => {
  // 年収 4,500,000、雇用保険 27,000、源泉 120,000
  const r = calcYearEnd({ pay: 4_500_000, employmentInsurance: 27_000, incomeTax: 120_000, months: 12 }, EMPTY_YEAR_END_INPUT);
  assert.equal(r.employmentIncome, 3_160_000);
  assert.equal(r.basic, 1_040_000);
  assert.equal(r.taxableIncome, 2_093_000);
  assert.equal(r.computedTax, 111_800);
  assert.equal(r.annualTax, 114_100); // 111,800×1.021=114,147.8 → 100円未満切り捨て
  assert.equal(r.difference, 5_900); // 還付
});

test("年末調整：扶養・保険・住宅ローン控除と前職", () => {
  const r = calcYearEnd(
    { pay: 3_000_000, employmentInsurance: 18_000, incomeTax: 50_000, months: 8 },
    { ...EMPTY_YEAR_END_INPUT, prevPay: 1_000_000, prevSocialInsurance: 150_000, prevIncomeTax: 20_000, lifeInsurance: 200_000, dependentsGeneral: 1, housingLoanCredit: 999_999 },
  );
  assert.equal(r.totalPay, 4_000_000);
  assert.equal(r.lifeInsurance, 120_000); // 上限
  assert.equal(r.dependents, 380_000);
  assert.equal(r.housingLoanCredit, r.computedTax); // 税額を超えて引かない
  assert.equal(r.annualTax, 0);
  assert.equal(r.difference, 70_000);
});

test("年末調整：追加徴収になる例", () => {
  const r = calcYearEnd({ pay: 4_500_000, employmentInsurance: 27_000, incomeTax: 100_000, months: 12 }, EMPTY_YEAR_END_INPUT);
  assert.equal(r.difference, -14_100);
});

test("フォーム入力：全角・カンマ・空欄、上限チェック", () => {
  const form: Record<string, string> = { prevPay: "１,０００,０００", lifeInsurance: "40000", dependentsGeneral: "2", memo: "メモ" };
  const parsed = parseYearEndForm((k) => form[k] ?? "");
  assert.ok(parsed.ok);
  if (parsed.ok) {
    assert.equal(parsed.values.prevPay, 1_000_000);
    assert.equal(parsed.values.dependentsGeneral, 2);
    assert.equal(parsed.values.spouse, 0);
    assert.equal(parsed.values.memo, "メモ");
  }
  assert.equal(parseYearEndForm((k) => (k === "lifeInsurance" ? "130000" : "")).ok, false);
  assert.equal(parseYearEndForm((k) => (k === "spouse" ? "-1" : "")).ok, false);
});

test("保存済みJSONの読み込み", () => {
  const v = parseYearEndInput({ spouse: 380000, lifeInsurance: "x", memo: 3 });
  assert.equal(v.spouse, 380000);
  assert.equal(v.lifeInsurance, 0);
  assert.equal(v.memo, "");
  assert.deepEqual(parseYearEndInput(null), EMPTY_YEAR_END_INPUT);
});

const life = (v: Partial<typeof EMPTY_YEAR_END_INPUT>) => lifeInsuranceDeduction({ ...EMPTY_YEAR_END_INPUT, ...v });

test("生命保険：新制度の計算式と1円未満の切り上げ", () => {
  for (const [paid, expected] of [[20_000, 20_000], [20_001, 20_001], [40_000, 30_000], [60_000, 35_000], [60_001, 35_001], [80_000, 40_000], [500_000, 40_000]]) {
    assert.equal(life({ lifeGeneralNew: paid }).general, expected);
    assert.equal(life({ lifeMedical: paid }).medical, expected);
    assert.equal(life({ lifePensionNew: paid }).pension, expected);
  }
});

test("生命保険：旧制度の計算式", () => {
  for (const [paid, expected] of [[25_000, 25_000], [50_000, 37_500], [100_000, 50_000], [300_000, 50_000]]) {
    assert.equal(life({ lifeGeneralOld: paid }).general, expected);
    assert.equal(life({ lifePensionOld: paid }).pension, expected);
  }
});

test("生命保険：新旧両方は有利なほう、23歳未満の扶養がいれば一般だけ上限6万円", () => {
  assert.equal(life({ lifeGeneralNew: 80_000, lifeGeneralOld: 50_000 }).general, 40_000);
  assert.equal(life({ lifeGeneralNew: 80_000, lifeGeneralOld: 100_000 }).general, 50_000);
  assert.equal(life({ lifeGeneralNew: 30_000, childrenUnder23: 1 }).general, 30_000);
  assert.equal(life({ lifeGeneralNew: 60_000, childrenUnder23: 1 }).general, 45_000);
  assert.equal(life({ lifeGeneralNew: 120_000, childrenUnder23: 2 }).general, 60_000);
  assert.equal(life({ lifeGeneralNew: 20_000, lifeGeneralOld: 100_000, childrenUnder23: 1 }).general, 60_000);
  assert.equal(life({ lifeGeneralOld: 300_000, childrenUnder23: 1 }).general, 50_000);
  assert.equal(life({ lifeMedical: 120_000, childrenUnder23: 1 }).medical, 40_000);
});

test("生命保険：合計12万円まで。保険料があれば直接入力の控除額は使わない", () => {
  assert.equal(life({ lifeGeneralNew: 200_000, lifeMedical: 200_000, lifePensionNew: 200_000, childrenUnder23: 1 }).total, 120_000);
  assert.equal(life({ lifeGeneralNew: 60_000, lifeInsurance: 100_000 }).total, 35_000);
  assert.equal(life({ lifeInsurance: 40_000 }).total, 40_000);
});

test("地震保険：旧長期と合わせて5万円まで", () => {
  assert.equal(earthquakeInsuranceDeduction(30_000, 0), 30_000);
  assert.equal(earthquakeInsuranceDeduction(70_000, 0), 50_000);
  assert.equal(earthquakeInsuranceDeduction(0, 10_000), 10_000);
  assert.equal(earthquakeInsuranceDeduction(0, 15_000), 12_500);
  assert.equal(earthquakeInsuranceDeduction(0, 90_000), 15_000);
  assert.equal(earthquakeInsuranceDeduction(45_000, 20_000), 50_000);
});

test("はがきの保険料が年税額の計算に入る", () => {
  const r = calcYearEnd({ pay: 4_500_000, employmentInsurance: 27_000, incomeTax: 120_000, months: 12 }, { ...EMPTY_YEAR_END_INPUT, lifeGeneralNew: 60_000, earthquakeInsurance: 60_000 });
  assert.equal(r.lifeInsurance, 35_000);
  assert.equal(r.earthquakeInsurance, 50_000);
  assert.equal(r.taxableIncome, 2_008_000);
});
