import test from "node:test";
import assert from "node:assert/strict";
import {
  excludeConsumptionTax,
  findDefaultSalaryRule,
  parseSalarySettingInput,
  parseServiceTiers,
  productCommission,
  storeServiceCommission,
  tierRate,
  residentTaxFiscalYear,
  residentTaxMonths,
  residentTaxFor,
  parseResidentTaxSchedule,
} from "../lib/payrollRules";
import { draftSalary } from "../lib/payrollDraft";

const tiers = () => findDefaultSalaryRule("長橋美希", "shell-valley")!.serviceTiers;

test("シェルバレーの技術売上の段階で率が決まる", () => {
  const t = tiers();
  assert.equal(tierRate(709_999, t), 0);
  assert.equal(tierRate(710_000, t), 2);
  assert.equal(tierRate(809_999, t), 2);
  assert.equal(tierRate(810_000, t), 5);
  assert.equal(tierRate(909_999, t), 5);
  assert.equal(tierRate(910_000, t), 7);
  assert.equal(tierRate(1_009_999, t), 7);
  assert.equal(tierRate(1_010_000, t), 10);
  assert.equal(tierRate(1_109_999, t), 10);
  assert.equal(tierRate(1_110_000, t), 13);
});

test("技術歩合は売上全体×率（円未満切り捨て）", () => {
  assert.deepEqual(storeServiceCommission(850_000, tiers()), { rate: 5, amount: 42_500 });
  assert.deepEqual(storeServiceCommission(700_000, tiers()), { rate: 0, amount: 0 });
  assert.deepEqual(storeServiceCommission(1_234_567, tiers()), { rate: 13, amount: 160_493 });
});

test("商品歩合は店販売上から消費税10%を引いた額×率", () => {
  assert.equal(excludeConsumptionTax(11_000), 10_000);
  assert.equal(excludeConsumptionTax(1_100), 1_000);
  assert.equal(excludeConsumptionTax(1_000), 909);
  assert.deepEqual(productCommission(55_000, 10), { taxExcluded: 50_000, amount: 5_000 });
  assert.deepEqual(productCommission(12_345, 10), { taxExcluded: 11_222, amount: 1_122 });
});

test("初期値：長橋さんは技術段階と商品10%、吉田さん・貝谷さんは基本給のみ", () => {
  const nagahashi = findDefaultSalaryRule("長橋 美希", "shell-valley")!;
  assert.equal(nagahashi.baseSalary, 280_000);
  assert.equal(nagahashi.productRate, 10);
  assert.equal(findDefaultSalaryRule("長橋美希", "lien"), undefined);
  assert.deepEqual(findDefaultSalaryRule("吉田　麻也", "lien"), { baseSalary: 108_000, serviceTiers: [], productRate: 0, residentTax: 0, residentTaxSchedule: {} });
  assert.equal(findDefaultSalaryRule("貝谷奈々", "chura-re")?.baseSalary, 108_000);
  assert.equal(findDefaultSalaryRule("登録のないスタッフ", "lien"), undefined);
});

test("仮登録：基本給＋技術歩合＋商品歩合、住民税は設定値", () => {
  const draft = draftSalary(
    { baseSalary: 280_000, serviceTiers: tiers(), productRate: 10, residentTax: 12_000, residentTaxSchedule: {} },
    { service: 850_000, product: 55_000 },
    { insuranceRate: 0, storeName: "shell valley", yearMonth: "2026-11" }
  );
  assert.equal(draft.values.baseSalary, 280_000);
  assert.equal(draft.values.serviceCommission, 42_500);
  assert.equal(draft.values.productCommission, 5_000);
  assert.equal(draft.values.residentTax, 12_000);
  assert.match(draft.note, /850,000×5%/);
  assert.match(draft.note, /税抜）¥50,000×10%/);
});

test("給料設定フォームの入力検証", () => {
  const ok = parseSalarySettingInput({ baseSalary: "２８０，０００", productRate: "10%", residentTax: "", tierMins: ["810000", "", "710000"], tierRates: ["5", "", "2"] });
  assert.deepEqual(ok, { ok: true, values: { baseSalary: 280_000, serviceTiers: [{ min: 710_000, rate: 2 }, { min: 810_000, rate: 5 }], productRate: 10, residentTax: 0, residentTaxSchedule: {} } });
  assert.equal(parseSalarySettingInput({ baseSalary: "1.5", productRate: "", residentTax: "", tierMins: [], tierRates: [] }).ok, false);
  assert.equal(parseSalarySettingInput({ baseSalary: "", productRate: "120", residentTax: "", tierMins: [], tierRates: [] }).ok, false);
  assert.equal(parseSalarySettingInput({ baseSalary: "", productRate: "", residentTax: "", tierMins: ["710000"], tierRates: [""] }).ok, false);
  assert.equal(parseSalarySettingInput({ baseSalary: "", productRate: "", residentTax: "", tierMins: ["1", "1"], tierRates: ["2", "3"] }).ok, false);
});

test("保存済みの段階（JSON）は検証して金額順に並べる", () => {
  assert.deepEqual(parseServiceTiers([{ min: 810000, rate: 5 }, { min: 710000, rate: 2 }, { bad: 1 }, null]), [{ min: 710_000, rate: 2 }, { min: 810_000, rate: 5 }]);
  assert.deepEqual(parseServiceTiers(null), []);
});

test("住民税の年度は6月〜翌5月", () => {
  assert.equal(residentTaxFiscalYear("2026-06"), 2026);
  assert.equal(residentTaxFiscalYear("2026-12"), 2026);
  assert.equal(residentTaxFiscalYear("2027-05"), 2026);
  assert.deepEqual(residentTaxMonths(2026), ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02", "2027-03", "2027-04", "2027-05"]);
});

test("住民税1年分：月別の額を優先し、ない月は月額。空欄の月は登録を消す", () => {
  const months = ["12300", "12000", "12000", "12000", "12000", "12000", "12000", "12000", "12000", "12000", "12000", ""];
  const parsed = parseSalarySettingInput({
    baseSalary: "", productRate: "", residentTax: "5000", tierMins: [], tierRates: [],
    residentTaxYear: "2026", residentTaxMonths: months,
    existingSchedule: { "2025-06": 9000, "2027-05": 11000 },
  });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const s = parsed.values;
  assert.equal(s.residentTaxSchedule["2025-06"], 9000); // 別の年度は残す
  assert.equal(s.residentTaxSchedule["2026-06"], 12300);
  assert.equal(s.residentTaxSchedule["2027-04"], 12000);
  assert.equal("2027-05" in s.residentTaxSchedule, false); // 空欄で消える
  assert.equal(residentTaxFor(s, "2026-06"), 12300);
  assert.equal(residentTaxFor(s, "2027-05"), 5000);
  const draft = draftSalary(s, { service: 0, product: 0 }, { insuranceRate: 0, storeName: "", yearMonth: "2026-06" });
  assert.equal(draft.values.residentTax, 12300);
  assert.equal(parseSalarySettingInput({ baseSalary: "", productRate: "", residentTax: "", tierMins: [], tierRates: [], residentTaxYear: "2026", residentTaxMonths: ["1.5"] }).ok, false);
  assert.deepEqual(parseResidentTaxSchedule({ "2026-06": 100, bad: 1, "2026-13": 5, "2026-07": -1 }), { "2026-06": 100 });
});

test("給料は翌月10日支払い（年またぎは年も表示）", async () => {
  const { paymentDateLabel } = await import("../lib/payroll");
  assert.equal(paymentDateLabel("2026-11"), "12月10日");
  assert.equal(paymentDateLabel("2026-01"), "2月10日");
  assert.equal(paymentDateLabel("2026-12"), "2027年1月10日");
});
