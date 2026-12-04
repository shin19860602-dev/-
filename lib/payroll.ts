// 給料の支給合計・控除合計・差引合計はここでのみ計算し、DBには内訳のみ保存する（保存後に食い違いが起きないようにするため）

// 給料は翌月10日支払い。"2026-11" → "12月10日"、"2026-12" → "2027年1月10日"（年をまたぐ場合は年も表示）
export function paymentDateLabel(yearMonth: string): string {
  const [y, m] = yearMonth.split("-").map(Number);
  const payYear = m === 12 ? y + 1 : y;
  const payMonth = m === 12 ? 1 : m + 1;
  return `${payYear !== y ? `${payYear}年` : ""}${payMonth}月10日`;
}

export type SalaryPayments = {
  baseSalary: number;
  serviceCommission: number;
  productCommission: number;
  specialAllowance: number;
};

export type SalaryDeductions = {
  employmentInsurance: number;
  incomeTax: number;
  residentTax: number;
};

export function salaryGross(s: SalaryPayments): number {
  return s.baseSalary + s.serviceCommission + s.productCommission + s.specialAllowance;
}

export function salaryDeduction(s: SalaryDeductions): number {
  return s.employmentInsurance + s.incomeTax + s.residentTax;
}

export function salaryNet(s: SalaryPayments & SalaryDeductions): number {
  return salaryGross(s) - salaryDeduction(s);
}
