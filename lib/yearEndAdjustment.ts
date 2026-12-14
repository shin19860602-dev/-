// 年末調整（令和8年＝2026年分）の計算
// 税額の根拠：令和8年分の改正（給与所得控除の最低74万円、基礎控除の最大104万円）。
// ※税制は毎年変わるため、最終的な金額は税理士・国税庁の資料で確認すること。

export type YearEndInput = {
  // 前の勤め先（今年の途中で入社した人のみ）
  prevPay: number; // 前職の支払金額
  prevSocialInsurance: number; // 前職の社会保険料
  prevIncomeTax: number; // 前職の源泉徴収税額
  // 控除（申告書から）
  otherSocialInsurance: number; // 給料天引き以外の社会保険料（国民年金・国民健康保険など）
  smallBusinessMutualAid: number; // 小規模企業共済等掛金（iDeCoなど）
  // 生命保険：控除証明書（はがき）の1年間の保険料。種類ごとの合計
  lifeGeneralNew: number; // 一般（新制度）
  lifeGeneralOld: number; // 一般（旧制度）
  lifeMedical: number; // 介護医療
  lifePensionNew: number; // 個人年金（新制度）
  lifePensionOld: number; // 個人年金（旧制度）
  childrenUnder23: number; // 23歳未満の扶養親族の人数（16歳未満も含む。一般・新制度の上限が6万円になる）
  lifeInsurance: number; // 計算済みの控除額。上の保険料がすべて空のときだけ使う
  earthquakeInsurance: number; // 地震保険料（払った額。控除は5万円まで）
  earthquakeOldLong: number; // 旧長期損害保険料（払った額）
  spouse: number; // 配偶者控除・配偶者特別控除の額
  dependentsGeneral: number; // 一般の扶養親族（16〜18歳・23〜69歳）の人数：38万円
  dependentsSpecific: number; // 特定扶養親族（19〜22歳）の人数：63万円
  dependentsElderly: number; // 老人扶養親族（70歳以上・同居老親以外）の人数：48万円
  dependentsElderlyLiving: number; // 同居老親等の人数：58万円
  specificRelative: number; // 特定親族特別控除の額
  disabilityEtc: number; // 障害者・寡婦・ひとり親・勤労学生の控除の合計額
  housingLoanCredit: number; // 住宅借入金等特別控除の額（税額から引く）
  memo: string;
};

export const YEAR_END_NUMBER_FIELDS = [
  "prevPay",
  "prevSocialInsurance",
  "prevIncomeTax",
  "otherSocialInsurance",
  "smallBusinessMutualAid",
  "lifeGeneralNew",
  "lifeGeneralOld",
  "lifeMedical",
  "lifePensionNew",
  "lifePensionOld",
  "childrenUnder23",
  "lifeInsurance",
  "earthquakeInsurance",
  "earthquakeOldLong",
  "spouse",
  "dependentsGeneral",
  "dependentsSpecific",
  "dependentsElderly",
  "dependentsElderlyLiving",
  "specificRelative",
  "disabilityEtc",
  "housingLoanCredit",
] as const satisfies readonly (keyof YearEndInput)[];

export const EMPTY_YEAR_END_INPUT: YearEndInput = {
  prevPay: 0,
  prevSocialInsurance: 0,
  prevIncomeTax: 0,
  otherSocialInsurance: 0,
  smallBusinessMutualAid: 0,
  lifeGeneralNew: 0,
  lifeGeneralOld: 0,
  lifeMedical: 0,
  lifePensionNew: 0,
  lifePensionOld: 0,
  childrenUnder23: 0,
  lifeInsurance: 0,
  earthquakeInsurance: 0,
  earthquakeOldLong: 0,
  spouse: 0,
  dependentsGeneral: 0,
  dependentsSpecific: 0,
  dependentsElderly: 0,
  dependentsElderlyLiving: 0,
  specificRelative: 0,
  disabilityEtc: 0,
  housingLoanCredit: 0,
  memo: "",
};

// 上限（入力ミス防止）
export const LIFE_INSURANCE_MAX = 120000;
export const EARTHQUAKE_INSURANCE_MAX = 50000;
export const SPOUSE_MAX = 380000;
export const DEPENDENT_AMOUNTS = { general: 380000, specific: 630000, elderly: 480000, elderlyLiving: 580000 };

// 生命保険料控除の計算式（国税庁タックスアンサー No.1140）。1円未満は切り上げ
function lifeNew(paid: number): number {
  if (paid <= 20_000) return paid;
  if (paid <= 40_000) return Math.ceil(paid / 2) + 10_000;
  if (paid <= 80_000) return Math.ceil(paid / 4) + 20_000;
  return 40_000;
}

// 23歳未満の扶養親族がいる人の一般・新制度（令和8・9年分の特例）
function lifeNewWithChild(paid: number): number {
  if (paid <= 30_000) return paid;
  if (paid <= 60_000) return Math.ceil(paid / 2) + 15_000;
  if (paid <= 120_000) return Math.ceil(paid / 4) + 30_000;
  return 60_000;
}

function lifeOld(paid: number): number {
  if (paid <= 25_000) return paid;
  if (paid <= 50_000) return Math.ceil(paid / 2) + 12_500;
  if (paid <= 100_000) return Math.ceil(paid / 4) + 25_000;
  return 50_000;
}

// 新旧の両方があるとき：「新＋旧（上限あり）」と「旧だけ」の有利なほう
function combineLife(newDeduction: number, oldDeduction: number, cap: number): number {
  return Math.max(Math.min(newDeduction + oldDeduction, cap), oldDeduction);
}

export type LifeInsuranceDetail = {
  fromPremiums: boolean; // はがきの保険料から計算したか（falseなら控除額の直接入力）
  general: number;
  medical: number;
  pension: number;
  total: number; // 12万円まで
};

export function lifeInsuranceDeduction(input: YearEndInput): LifeInsuranceDetail {
  const fromPremiums =
    input.lifeGeneralNew + input.lifeGeneralOld + input.lifeMedical + input.lifePensionNew + input.lifePensionOld > 0;
  if (!fromPremiums) {
    return { fromPremiums, general: 0, medical: 0, pension: 0, total: Math.min(input.lifeInsurance, LIFE_INSURANCE_MAX) };
  }
  const hasChild = input.childrenUnder23 > 0;
  const general = combineLife(
    hasChild ? lifeNewWithChild(input.lifeGeneralNew) : lifeNew(input.lifeGeneralNew),
    lifeOld(input.lifeGeneralOld),
    // 特例の上限6万円は、新制度の保険料を払っている場合だけ
    hasChild && input.lifeGeneralNew > 0 ? 60_000 : 40_000,
  );
  const medical = lifeNew(input.lifeMedical);
  const pension = combineLife(lifeNew(input.lifePensionNew), lifeOld(input.lifePensionOld), 40_000);
  return { fromPremiums, general, medical, pension, total: Math.min(general + medical + pension, LIFE_INSURANCE_MAX) };
}

// 地震保険料控除（国税庁タックスアンサー No.1145）
export function earthquakeInsuranceDeduction(earthquake: number, oldLong: number): number {
  const old = oldLong <= 10_000 ? oldLong : oldLong <= 20_000 ? Math.ceil(oldLong / 2) + 5_000 : 15_000;
  return Math.min(Math.min(earthquake, EARTHQUAKE_INSURANCE_MAX) + old, EARTHQUAKE_INSURANCE_MAX);
}

// 年末調整の対象＝その年に支払った給料（翌月10日払い）→ 前年12月分〜その年11月分
export function yearEndSalaryMonths(year: number): string[] {
  const months = [`${year - 1}-12`];
  for (let m = 1; m <= 11; m++) months.push(`${year}-${String(m).padStart(2, "0")}`);
  return months;
}

// 給与所得（給与所得控除後の金額）。660万円未満は年末調整用の表（4,000円刻み）に合わせる
export function employmentIncome(pay: number): number {
  if (pay <= 0) return 0;
  if (pay < 2_200_000) return Math.max(0, pay - 740_000);
  if (pay < 6_600_000) {
    const a = Math.floor(pay / 4000) * 4000;
    if (pay < 3_600_000) return Math.floor(a * 0.7) - 80_000;
    return Math.floor(a * 0.8) - 440_000;
  }
  if (pay < 8_500_000) return Math.floor(pay * 0.9) - 1_100_000;
  return pay - 1_950_000;
}

// 基礎控除（令和8年分）：合計所得金額で決まる
export function basicDeduction(totalIncome: number): number {
  if (totalIncome <= 4_890_000) return 1_040_000;
  if (totalIncome <= 6_550_000) return 670_000;
  if (totalIncome <= 23_500_000) return 620_000;
  if (totalIncome <= 24_000_000) return 480_000;
  if (totalIncome <= 24_500_000) return 320_000;
  if (totalIncome <= 25_000_000) return 160_000;
  return 0;
}

// 所得税の速算表（課税所得は1,000円未満切り捨て済み）
export function incomeTaxOnTaxable(taxable: number): number {
  if (taxable <= 0) return 0;
  const brackets: [number, number, number][] = [
    [1_949_000, 0.05, 0],
    [3_299_000, 0.1, 97_500],
    [6_949_000, 0.2, 427_500],
    [8_999_000, 0.23, 636_000],
    [17_999_000, 0.33, 1_536_000],
    [39_999_000, 0.4, 2_796_000],
    [Infinity, 0.45, 4_796_000],
  ];
  const [, rate, minus] = brackets.find(([max]) => taxable <= max)!;
  return Math.max(0, Math.floor(taxable * rate - minus));
}

export type YearEndTotals = { pay: number; employmentInsurance: number; incomeTax: number; months: number };

export type YearEndResult = {
  totalPay: number; // 支払金額（前職含む）
  employmentIncome: number; // 給与所得控除後
  socialInsurance: number; // 社会保険料等控除（給料天引き＋前職＋その他）
  smallBusinessMutualAid: number;
  lifeInsurance: number;
  earthquakeInsurance: number;
  spouse: number;
  dependents: number;
  specificRelative: number;
  disabilityEtc: number;
  basic: number; // 基礎控除
  totalDeductions: number;
  taxableIncome: number; // 課税所得（1,000円未満切り捨て）
  computedTax: number; // 算出所得税額
  housingLoanCredit: number; // 実際に引けた住宅ローン控除
  annualTax: number; // 年調年税額（復興税込み・100円未満切り捨て）
  withheld: number; // 源泉徴収済みの税額（前職含む）
  difference: number; // ＋なら還付、−なら追加徴収
};

export function calcYearEnd(totals: YearEndTotals, input: YearEndInput): YearEndResult {
  const totalPay = totals.pay + input.prevPay;
  const income = employmentIncome(totalPay);
  const socialInsurance = totals.employmentInsurance + input.prevSocialInsurance + input.otherSocialInsurance;
  const lifeInsurance = lifeInsuranceDeduction(input).total;
  const earthquakeInsurance = earthquakeInsuranceDeduction(input.earthquakeInsurance, input.earthquakeOldLong);
  const spouse = Math.min(input.spouse, SPOUSE_MAX);
  const dependents =
    input.dependentsGeneral * DEPENDENT_AMOUNTS.general +
    input.dependentsSpecific * DEPENDENT_AMOUNTS.specific +
    input.dependentsElderly * DEPENDENT_AMOUNTS.elderly +
    input.dependentsElderlyLiving * DEPENDENT_AMOUNTS.elderlyLiving;
  const basic = basicDeduction(income);
  const totalDeductions =
    socialInsurance +
    input.smallBusinessMutualAid +
    lifeInsurance +
    earthquakeInsurance +
    spouse +
    dependents +
    input.specificRelative +
    input.disabilityEtc +
    basic;
  const taxableIncome = Math.max(0, Math.floor((income - totalDeductions) / 1000) * 1000);
  const computedTax = incomeTaxOnTaxable(taxableIncome);
  const housingLoanCredit = Math.min(input.housingLoanCredit, computedTax);
  const annualTax = Math.floor(((computedTax - housingLoanCredit) * 1.021) / 100) * 100;
  const withheld = totals.incomeTax + input.prevIncomeTax;
  return {
    totalPay,
    employmentIncome: income,
    socialInsurance,
    smallBusinessMutualAid: input.smallBusinessMutualAid,
    lifeInsurance,
    earthquakeInsurance,
    spouse,
    dependents,
    specificRelative: input.specificRelative,
    disabilityEtc: input.disabilityEtc,
    basic,
    totalDeductions,
    taxableIncome,
    computedTax,
    housingLoanCredit,
    annualTax,
    withheld,
    difference: withheld - annualTax,
  };
}

// 保存済みJSON → 入力値（壊れた値は0にする）
export function parseYearEndInput(value: unknown): YearEndInput {
  const out: YearEndInput = { ...EMPTY_YEAR_END_INPUT };
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  const obj = value as Record<string, unknown>;
  for (const key of YEAR_END_NUMBER_FIELDS) {
    const n = Number(obj[key]);
    out[key] = Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  }
  out.memo = typeof obj.memo === "string" ? obj.memo.slice(0, 500) : "";
  return out;
}

const toHalfWidth = (s: string) => s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

// フォーム入力 → 入力値（全角数字・カンマ可。空欄は0）
export function parseYearEndForm(get: (key: string) => string): { ok: true; values: YearEndInput } | { ok: false; error: string } {
  const values: YearEndInput = { ...EMPTY_YEAR_END_INPUT };
  for (const key of YEAR_END_NUMBER_FIELDS) {
    const raw = toHalfWidth(get(key)).replace(/[,，\s円人]/g, "");
    if (raw === "") continue;
    if (!/^\d+$/.test(raw)) return { ok: false, error: "金額・人数は0以上の数字で入力してください。" };
    const n = Number(raw);
    if (n > 100_000_000) return { ok: false, error: "金額が大きすぎます。" };
    values[key] = n;
  }
  if (values.lifeInsurance > LIFE_INSURANCE_MAX) return { ok: false, error: "生命保険料控除は12万円までです。" };
  if (values.spouse > SPOUSE_MAX) return { ok: false, error: "配偶者（特別）控除は38万円までです。" };
  for (const key of ["dependentsGeneral", "dependentsSpecific", "dependentsElderly", "dependentsElderlyLiving", "childrenUnder23"] as const) {
    if (values[key] > 20) return { ok: false, error: "扶養の人数が多すぎます。" };
  }
  values.memo = get("memo").slice(0, 500);
  return { ok: true, values };
}
