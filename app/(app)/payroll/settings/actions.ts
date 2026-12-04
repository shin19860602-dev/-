"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { parseResidentTaxSchedule, parseSalarySettingInput } from "@/lib/payrollRules";

// オーナーがスタッフごとの給料設定（基本給・技術歩合の段階・商品歩合の率・住民税）を保存する
export async function saveSalarySetting(formData: FormData) {
  const session = await requireSession();
  if (!session || session.role !== "OWNER") return { ok: false as const, error: "権限がありません。" };

  const staffId = String(formData.get("staffId") ?? "");
  const staff = staffId ? await prisma.staff.findUnique({ where: { id: staffId } }) : null;
  if (!staff || staff.role === "OWNER") return { ok: false as const, error: "スタッフが見つかりません。" };

  const existing = await prisma.salarySetting.findUnique({ where: { staffId } });
  const parsed = parseSalarySettingInput({
    baseSalary: String(formData.get("baseSalary") ?? ""),
    productRate: String(formData.get("productRate") ?? ""),
    residentTax: String(formData.get("residentTax") ?? ""),
    tierMins: formData.getAll("tierMin").map(String),
    tierRates: formData.getAll("tierRate").map(String),
    residentTaxYear: String(formData.get("residentTaxYear") ?? ""),
    residentTaxMonths: formData.getAll("residentTaxMonth").map(String),
    existingSchedule: parseResidentTaxSchedule(existing?.residentTaxSchedule),
  });
  if (!parsed.ok) return { ok: false as const, error: parsed.error };

  const data = {
    baseSalary: parsed.values.baseSalary,
    serviceTiers: parsed.values.serviceTiers,
    productRate: parsed.values.productRate,
    residentTax: parsed.values.residentTax,
    residentTaxSchedule: parsed.values.residentTaxSchedule,
  };
  await prisma.salarySetting.upsert({ where: { staffId }, update: data, create: { staffId, ...data } });

  revalidatePath("/payroll");
  revalidatePath("/payroll/settings");
  return { ok: true as const };
}
