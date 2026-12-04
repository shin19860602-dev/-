// スタッフごとの給料設定と、仮登録（未保存の月の自動計算）。
// 設定は「設定・給料設定」画面で保存した値（SalarySetting）を使い、未保存のスタッフは下の初期値を使う。
// 給料が保存済みの月は上書きしない。

export type CommissionTier = { min: number; rate: number }; // min円以上で rate（%）。該当する最も高い段階の率

export type SalarySettingValues = {
  baseSalary: number; // 基本給
  serviceTiers: CommissionTier[]; // 技術歩合：所属店舗の技術売上（ポイント込み）全体×該当段階の率
  productRate: number; // 商品歩合：所属店舗の店販売上（税抜）×率（%）
  residentTax: number; // 住民税（月別の登録がない月に使う月額）
  residentTaxSchedule: Record<string, number>; // 住民税の月別の額（"2026-06" → 円）。1年分＝6月〜翌5月
};

// 住民税の年度（6月〜翌5月）。yearMonth が属する年度の開始年
export function residentTaxFiscalYear(yearMonth: string): number {
  const [y, m] = yearMonth.split("-").map(Number);
  return m >= 6 ? y : y - 1;
}

// 年度の12か月（startYear年6月〜翌年5月）
export function residentTaxMonths(startYear: number): string[] {
  return Array.from({ length: 12 }, (_, i) => {
    const month = ((5 + i) % 12) + 1;
    const year = i < 7 ? startYear : startYear + 1;
    return `${year}-${String(month).padStart(2, "0")}`;
  });
}

// その月の住民税：月別の登録があればその額、なければ月額
export function residentTaxFor(setting: Pick<SalarySettingValues, "residentTax" | "residentTaxSchedule">, yearMonth: string): number {
  return setting.residentTaxSchedule[yearMonth] ?? setting.residentTax;
}

// DBの residentTaxSchedule（JSON）を検証して取り出す
export function parseResidentTaxSchedule(value: unknown): Record<string, number> {
  const result: Record<string, number> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return result;
  for (const [key, amount] of Object.entries(value as Record<string, unknown>)) {
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(key) && typeof amount === "number" && Number.isInteger(amount) && amount >= 0) result[key] = amount;
  }
  return result;
}

type DefaultRule = Omit<SalarySettingValues, "residentTaxSchedule"> & { staffName: string; storeSlug?: string };

// シェルバレーの店舗技術売上に応じた技術歩合（2026-12-04 ユーザー指定）
const SHELL_VALLEY_TIERS: CommissionTier[] = [
  { min: 710_000, rate: 2 },
  { min: 810_000, rate: 5 },
  { min: 910_000, rate: 7 },
  { min: 1_010_000, rate: 10 },
  { min: 1_110_000, rate: 13 },
];

// 画面で一度も保存していないスタッフの初期値（2026-12-04 ユーザー指定）
export const DEFAULT_SALARY_RULES: DefaultRule[] = [
  { staffName: "長橋美希", storeSlug: "shell-valley", baseSalary: 280_000, serviceTiers: SHELL_VALLEY_TIERS, productRate: 10, residentTax: 0 },
  { staffName: "吉田麻也", storeSlug: "lien", baseSalary: 108_000, serviceTiers: [], productRate: 0, residentTax: 0 },
  { staffName: "貝谷奈々", baseSalary: 108_000, serviceTiers: [], productRate: 0, residentTax: 0 },
];

const normalizeName = (name: string) => name.replace(/[\s　]/g, "");

export function findDefaultSalaryRule(staffName: string, storeSlug?: string | null): SalarySettingValues | undefined {
  const name = normalizeName(staffName);
  const rule = DEFAULT_SALARY_RULES.find((r) => normalizeName(r.staffName) === name && (!r.storeSlug || r.storeSlug === storeSlug));
  if (!rule) return undefined;
  return { baseSalary: rule.baseSalary, serviceTiers: rule.serviceTiers, productRate: rule.productRate, residentTax: rule.residentTax, residentTaxSchedule: {} };
}

// DBの serviceTiers（JSON）を検証して取り出す。不正な要素は捨て、金額の小さい順に並べる
export function parseServiceTiers(value: unknown): CommissionTier[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((t): t is CommissionTier => !!t && typeof t === "object" && Number.isFinite((t as CommissionTier).min) && Number.isFinite((t as CommissionTier).rate))
    .map((t) => ({ min: Math.max(0, Math.floor(t.min)), rate: Math.max(0, t.rate) }))
    .sort((a, b) => a.min - b.min);
}

export function tierRate(sales: number, tiers: CommissionTier[]): number {
  let rate = 0;
  for (const tier of tiers) if (sales >= tier.min) rate = Math.max(rate, tier.rate);
  return rate;
}

// 売上全体に該当段階の率をかける（円未満切り捨て）
export function storeServiceCommission(sales: number, tiers: CommissionTier[]): { rate: number; amount: number } {
  const rate = tierRate(sales, tiers);
  return { rate, amount: Math.floor((sales * rate) / 100) };
}

// 店販売上（税込）から消費税10%を除いた額（円未満切り捨て）
export const excludeConsumptionTax = (taxIncluded: number) => Math.floor((taxIncluded * 10) / 11);

// 商品歩合＝店販売上（税抜）×率（円未満切り捨て）
export function productCommission(taxIncludedSales: number, rate: number): { taxExcluded: number; amount: number } {
  const taxExcluded = excludeConsumptionTax(taxIncludedSales);
  return { taxExcluded, amount: Math.floor((taxExcluded * rate) / 100) };
}

// 給料設定フォームの入力を検証する（金額は0以上の整数、率は0〜100）
export function parseSalarySettingInput(input: {
  baseSalary: string;
  productRate: string;
  residentTax: string;
  tierMins: string[];
  tierRates: string[];
  // 住民税1年分：年度（6月始まりの年）と12か月分の額。空欄の月は月別の登録を消し、月額を使う
  residentTaxYear?: string;
  residentTaxMonths?: string[];
  existingSchedule?: Record<string, number>;
}): { ok: true; values: SalarySettingValues } | { ok: false; error: string } {
  const digits = (s: string) => s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[,，円\s]/g, "");
  const amount = (s: string) => {
    const v = digits(s);
    if (!v) return 0;
    const n = Number(v);
    return Number.isInteger(n) && n >= 0 ? n : null;
  };
  const rate = (s: string) => {
    const v = digits(s).replace(/[%％]/g, "").replace("．", ".");
    if (!v) return 0;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
  };
  const baseSalary = amount(input.baseSalary);
  if (baseSalary === null) return { ok: false, error: "基本給をご確認ください。" };
  const residentTax = amount(input.residentTax);
  if (residentTax === null) return { ok: false, error: "住民税をご確認ください。" };
  const productRate = rate(input.productRate);
  if (productRate === null) return { ok: false, error: "商品歩合の率をご確認ください（0〜100%）。" };
  const tiers: CommissionTier[] = [];
  for (let i = 0; i < Math.max(input.tierMins.length, input.tierRates.length); i++) {
    const minRaw = input.tierMins[i] ?? "";
    const rateRaw = input.tierRates[i] ?? "";
    if (!digits(minRaw) && !digits(rateRaw)) continue; // 空の行は無視
    const min = amount(minRaw);
    const r = rate(rateRaw);
    if (min === null || r === null || !digits(minRaw) || !digits(rateRaw)) {
      return { ok: false, error: `技術歩合の${i + 1}段目（売上と率）をご確認ください。` };
    }
    tiers.push({ min, rate: r });
  }
  tiers.sort((a, b) => a.min - b.min);
  if (new Set(tiers.map((t) => t.min)).size !== tiers.length) return { ok: false, error: "技術歩合に同じ売上の段階が重複しています。" };
  const residentTaxSchedule = { ...(input.existingSchedule ?? {}) };
  if (input.residentTaxYear) {
    const year = Number(input.residentTaxYear);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return { ok: false, error: "住民税の年度をご確認ください。" };
    const months = residentTaxMonths(year);
    for (let i = 0; i < months.length; i++) {
      const raw = input.residentTaxMonths?.[i] ?? "";
      if (!digits(raw)) {
        delete residentTaxSchedule[months[i]];
        continue;
      }
      const v = amount(raw);
      if (v === null) return { ok: false, error: `住民税の${Number(months[i].slice(5))}月の金額をご確認ください。` };
      residentTaxSchedule[months[i]] = v;
    }
  }
  return { ok: true, values: { baseSalary, serviceTiers: tiers, productRate, residentTax, residentTaxSchedule } };
}

export function hasSalarySetting(s: SalarySettingValues): boolean {
  return s.baseSalary > 0 || s.serviceTiers.length > 0 || s.productRate > 0 || s.residentTax > 0 || Object.keys(s.residentTaxSchedule).length > 0;
}
