// スタッフごとの給料の自動計算ルール（仮登録用）。
// 給料が未保存の月だけ、このルールで計算した額を「仮登録」として表示し、オーナーが確認して保存すると確定する。
// 保存済みの給料は上書きしない。

export type CommissionTier = { min: number; rate: number }; // min円以上で rate（%）。min の大きい段階が優先

export type SalaryRule = {
  staffName: string; // 名前で照合（空白は無視）
  storeSlug?: string; // 指定があれば店舗も照合
  baseSalary: number;
  // 所属店舗の技術売上（ポイント込み）の合計に、該当段階の率をかけて技術歩合手当にする
  storeServiceTiers?: CommissionTier[];
};

// シェルバレーの店舗技術売上に応じた技術歩合（2026-12-04 ユーザー指定）
const SHELL_VALLEY_TIERS: CommissionTier[] = [
  { min: 710_000, rate: 2 },
  { min: 810_000, rate: 5 },
  { min: 910_000, rate: 7 },
  { min: 1_010_000, rate: 10 },
  { min: 1_110_000, rate: 13 },
];

export const SALARY_RULES: SalaryRule[] = [
  { staffName: "長橋美希", storeSlug: "shell-valley", baseSalary: 280_000, storeServiceTiers: SHELL_VALLEY_TIERS },
  { staffName: "吉田麻也", storeSlug: "lien", baseSalary: 108_000 },
  { staffName: "貝谷奈々", baseSalary: 108_000 },
];

const normalizeName = (name: string) => name.replace(/[\s　]/g, "");

export function findSalaryRule(staffName: string, storeSlug?: string | null): SalaryRule | undefined {
  const name = normalizeName(staffName);
  return SALARY_RULES.find((rule) => normalizeName(rule.staffName) === name && (!rule.storeSlug || rule.storeSlug === storeSlug));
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
