import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { jstParts, jstDate } from "@/lib/date";
import { salesBreakdown } from "@/lib/paymentTotals";

// 「本日」「今月」の境界は、サーバーの実行環境タイムゾーン（Vercel等では通常UTC）ではなく
// 常に日本時間で判定する（そうしないと深夜0時〜8時台に登録した売上が前日扱いになる）。

export function monthBounds(base: Date, offsetMonths: number) {
  const b = jstParts(base);
  const start = jstDate(b.year, b.month + offsetMonths, 1);
  const end = jstDate(b.year, b.month + offsetMonths + 1, 1);
  return { start, end };
}

export function dayBounds(base: Date, offsetDays: number) {
  const b = jstParts(base);
  const start = jstDate(b.year, b.month, b.date + offsetDays);
  const s = jstParts(start);
  const end = jstDate(s.year, s.month, s.date + 1);
  return { start, end };
}

// 同じ月日のまま年だけずらす（例: 去年の今日）
export function sameDayBounds(base: Date, offsetYears: number) {
  const b = jstParts(base);
  const start = jstDate(b.year + offsetYears, b.month, b.date);
  const s = jstParts(start);
  const end = jstDate(s.year, s.month, s.date + 1);
  return { start, end };
}

// その年の1/1〜今日（年間まとめの「年初来」集計に使う）
export function yearToDateBounds(base: Date, offsetYears: number) {
  const b = jstParts(base);
  const start = jstDate(b.year + offsetYears, 0, 1);
  const end = jstDate(b.year + offsetYears, b.month, b.date + 1);
  return { start, end };
}

export function pctDelta(current: number, previous: number): { pct: number; dir: "up" | "down" | "flat" } {
  if (previous === 0) return { pct: current === 0 ? 0 : 100, dir: current > 0 ? "up" : "flat" };
  const pct = ((current - previous) / previous) * 100;
  return { pct: Math.abs(pct), dir: pct > 0.05 ? "up" : pct < -0.05 ? "down" : "flat" };
}

export type VisitWithRelations = Prisma.VisitGetPayload<{
  include: { staff: { include: { store: true } }; customer: true; store: true };
}>;

export async function findVisits(where: Prisma.VisitWhereInput) {
  return prisma.visit.findMany({
    where,
    include: { staff: { include: { store: true } }, customer: true, store: true },
    orderBy: { date: "desc" },
  });
}

export async function repeatRate(storeId: string | undefined, monthStart: Date, monthEnd: Date) {
  const visits = await prisma.visit.findMany({
    where: { storeId, date: { gte: monthStart, lt: monthEnd } },
    select: { customerId: true },
  });
  if (visits.length === 0) return 0;
  const customerIds = [...new Set(visits.map((v) => v.customerId))];
  const priorVisits = await prisma.visit.findMany({
    where: { storeId, customerId: { in: customerIds }, date: { lt: monthStart } },
    select: { customerId: true },
    distinct: ["customerId"],
  });
  const returning = new Set(priorVisits.map((v) => v.customerId));
  const repeatCount = visits.filter((v) => returning.has(v.customerId)).length;
  return (repeatCount / visits.length) * 100;
}

export function niceMax(value: number): number {
  if (value <= 0) return 10;
  const magnitude = Math.pow(10, Math.floor(Math.log10(value)));
  const normalized = value / magnitude;
  let niceNormalized: number;
  if (normalized <= 1) niceNormalized = 1;
  else if (normalized <= 2) niceNormalized = 2;
  else if (normalized <= 5) niceNormalized = 5;
  else niceNormalized = 10;
  return niceNormalized * magnitude;
}

export const yen = (n: number) => `¥${Math.round(n).toLocaleString("ja-JP")}`;

// 技術売上（ポイント込み）。Visit.amount はポイント分を除いた登録額、pointAmount は技術売上のポイント分。
// 保存データは変えず、表示・集計の側で amount + pointAmount を技術売上として扱う。
export function visitServiceTotal(v: { amount: number; pointAmount?: number | null }): number {
  return v.amount + (v.pointAmount ?? 0);
}

// 売上合計＝技術売上（ポイント込み）＋商品売上（売上として集計する際は常にこちらを使う）。
// ポイントは技術売上に含まれているため、ここで別に足し直さないこと。
export function visitTotal(v: { amount: number; productAmount?: number | null; pointAmount?: number | null }): number {
  return visitServiceTotal(v) + (v.productAmount ?? 0);
}

export function summarizeVisits(
  visits: { amount: number; productAmount?: number | null; pointAmount?: number | null; paymentMethod?: string | null; customer: { id: string; gender?: string | null } }[]
) {
  const genderByCustomer = new Map<string, string | null | undefined>();
  for (const v of visits) genderByCustomer.set(v.customer.id, v.customer.gender);

  const genderCounts = new Map<string, number>();
  for (const gender of genderByCustomer.values()) {
    const key = gender ?? "unknown";
    genderCounts.set(key, (genderCounts.get(key) ?? 0) + 1);
  }

  // serviceTotal はポイント込みの技術売上。pointTotal はその内訳（うちポイント）で、合計に再加算しない。
  const serviceTotal = visits.reduce((a, v) => a + visitServiceTotal(v), 0);
  const productTotal = visits.reduce((a, v) => a + (v.productAmount ?? 0), 0);
  const pointTotal = visits.reduce((a, v) => a + (v.pointAmount ?? 0), 0);
  const total = serviceTotal + productTotal;
  const visitCount = visits.length;
  const customerCount = genderByCustomer.size;

  return {
    customerCount,
    genderCounts,
    serviceTotal,
    productTotal,
    pointTotal,
    total,
    visitCount,
    serviceAvg: visitCount ? serviceTotal / visitCount : 0,
    productAvg: visitCount ? productTotal / visitCount : 0,
    pointAvg: visitCount ? pointTotal / visitCount : 0,
    // 来店1件あたりの総額（技術＋商品）。serviceAvg と同じ来店件数で割るので、必ず serviceAvg 以上になる
    totalAvg: visitCount ? total / visitCount : 0,
    avgPerCustomer: customerCount ? total / customerCount : 0,
    // 技術売上＝現金＋クレジット＋ポイント（＋未登録）、商品売上＝現金＋クレジット（＋未登録）の内訳
    breakdown: salesBreakdown(visits),
  };
}

export type PeriodSummary = ReturnType<typeof summarizeVisits>;
