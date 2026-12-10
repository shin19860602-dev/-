"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { parseYearEndForm } from "@/lib/yearEndAdjustment";

// オーナーがスタッフごとの年末調整の控除（前職・扶養・保険など）を保存する
export async function saveYearEndAdjustment(formData: FormData) {
  const session = await requireSession();
  if (!session || session.role !== "OWNER") return { ok: false as const, error: "権限がありません。" };

  const staffId = String(formData.get("staffId") ?? "");
  const year = Number(formData.get("year"));
  if (!Number.isInteger(year) || year < 2026 || year > 2100) return { ok: false as const, error: "年が正しくありません。" };
  const staff = staffId ? await prisma.staff.findUnique({ where: { id: staffId } }) : null;
  if (!staff || staff.role === "OWNER") return { ok: false as const, error: "スタッフが見つかりません。" };

  const parsed = parseYearEndForm((key) => String(formData.get(key) ?? ""));
  if (!parsed.ok) return { ok: false as const, error: parsed.error };

  await prisma.yearEndAdjustment.upsert({
    where: { staffId_year: { staffId, year } },
    update: { input: parsed.values },
    create: { staffId, year, input: parsed.values },
  });

  revalidatePath("/payroll/year-end");
  return { ok: true as const };
}
