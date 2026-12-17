import type { Prisma } from "@prisma/client";
import { CATEGORY_SEPARATOR, LEGACY_CATEGORY_NAMES } from "./categories";
import { jstDate, jstParts } from "./date";

export type KarteFilters = {
  store?: string;
  q?: string;
  customer?: string;
  gender?: string;
  category?: string;
  from?: string;
  to?: string;
};

function parseDay(value: string | undefined) {
  if (!value) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = jstDate(year, month - 1, day);
  const parts = jstParts(date);
  return parts.year === year && parts.month === month - 1 && parts.date === day ? date : null;
}

export function buildKarteWhere(filters: KarteFilters, storeId?: string): { where: Prisma.CustomerWhereInput; error?: string } {
  const where: Prisma.CustomerWhereInput = { storeId, active: true };
  const q = filters.q?.trim();
  if (q) where.OR = [{ name: { contains: q, mode: "insensitive" } }, { kana: { contains: q, mode: "insensitive" } }];
  if (["male", "female", "other"].includes(filters.gender ?? "")) where.gender = filters.gender;
  if (filters.gender === "unknown") where.gender = null;

  const from = parseDay(filters.from);
  const to = parseDay(filters.to);
  if (from === null || to === null) return { where, error: "来店日を正しい日付で入力してください。" };
  if (from && to && from > to) return { where, error: "来店日の開始日は終了日以前にしてください。" };

  if (filters.category || from || to) {
    const visit: Prisma.VisitWhereInput = { storeId };
    if (filters.category === "uncategorized") {
      // 店販だけの来店は「店販」として扱うので、未分類には含めない
      visit.AND = [
        { OR: [{ category: null }, { category: "" }] },
        { OR: [{ menuName: { not: "" } }, { amount: { gt: 0 } }, { pointAmount: { gt: 0 } }] },
      ];
    } else if (filters.category === "product") {
      visit.productAmount = { gt: 0 };
    } else if (filters.category) {
      // 2つ選んだ来店は「縮毛矯正／カラー」の形なので、どちら側でも一致させる（部分一致だと「LEDエクステ」等を誤って拾う）
      // 以前の分類名（ヘアカラー→カラー）で保存された来店も一緒に探す
      const current = LEGACY_CATEGORY_NAMES[filters.category] ?? filters.category;
      const names = [current, ...Object.keys(LEGACY_CATEGORY_NAMES).filter((old) => LEGACY_CATEGORY_NAMES[old] === current)];
      visit.OR = names.flatMap((name) => [
        { category: name },
        { category: { startsWith: `${name}${CATEGORY_SEPARATOR}` } },
        { category: { endsWith: `${CATEGORY_SEPARATOR}${name}` } },
      ]);
    }
    if (from || to) {
      const end = to ? jstParts(to) : undefined;
      visit.date = { gte: from, lt: end ? jstDate(end.year, end.month, end.date + 1) : undefined };
    }
    // カテゴリと期間は、同じ来店記録に一致する必要がある。
    where.visits = { some: visit };
  }
  return { where };
}
