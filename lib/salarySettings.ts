import { prisma } from "@/lib/prisma";
import { findDefaultSalaryRule, parseResidentTaxSchedule, parseServiceTiers, type SalarySettingValues } from "@/lib/payrollRules";

export type EffectiveSalarySetting = SalarySettingValues & { source: "saved" | "default" };

// 画面で保存した給料設定を優先し、未保存のスタッフは初期値（lib/payrollRules.ts）を使う
export async function loadSalarySettings(staffList: { id: string; name: string; store?: { slug: string } | null }[]) {
  const saved = await prisma.salarySetting.findMany({ where: { staffId: { in: staffList.map((s) => s.id) } } });
  const savedByStaff = new Map(saved.map((s) => [s.staffId, s]));
  const result = new Map<string, EffectiveSalarySetting>();
  for (const staff of staffList) {
    const row = savedByStaff.get(staff.id);
    if (row) {
      result.set(staff.id, {
        source: "saved",
        baseSalary: row.baseSalary,
        serviceTiers: parseServiceTiers(row.serviceTiers),
        productRate: row.productRate,
        residentTax: row.residentTax,
        residentTaxSchedule: parseResidentTaxSchedule(row.residentTaxSchedule),
      });
      continue;
    }
    const fallback = findDefaultSalaryRule(staff.name, staff.store?.slug);
    if (fallback) result.set(staff.id, { source: "default", ...fallback });
  }
  return result;
}
