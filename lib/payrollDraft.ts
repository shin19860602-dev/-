import { calcIncomeTax } from "@/lib/incomeTax";
import { yen } from "@/lib/analytics";
import { productCommission, storeServiceCommission, type SalarySettingValues } from "@/lib/payrollRules";

// 給料設定と店舗のその月の売上から、仮登録の給料（内訳と計算根拠）を作る
export function draftSalary(
  setting: SalarySettingValues,
  sales: { service: number; product: number },
  context: { insuranceRate: number; storeName: string; month: number }
) {
  const notes = [`基本給 ${yen(setting.baseSalary)}`];
  let serviceCommission = 0;
  if (setting.serviceTiers.length) {
    const commission = storeServiceCommission(sales.service, setting.serviceTiers);
    serviceCommission = commission.amount;
    notes.push(`技術歩合＝${context.storeName}の${context.month}月技術売上（ポイント込み）${yen(sales.service)}×${commission.rate}%`);
  }
  let productAmount = 0;
  if (setting.productRate > 0) {
    const commission = productCommission(sales.product, setting.productRate);
    productAmount = commission.amount;
    notes.push(`商品歩合＝${context.month}月店販売上（税抜）${yen(commission.taxExcluded)}×${setting.productRate}%`);
  }
  const gross = setting.baseSalary + serviceCommission + productAmount;
  const employmentInsurance = Math.round((gross * context.insuranceRate) / 100);
  const incomeTax = calcIncomeTax(gross - employmentInsurance);
  return {
    note: notes.join("・"),
    values: {
      baseSalary: setting.baseSalary,
      serviceCommission,
      productCommission: productAmount,
      specialAllowance: 0,
      employmentInsurance,
      incomeTax,
      residentTax: setting.residentTax,
      memo: null as string | null,
    },
  };
}
