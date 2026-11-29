import Link from "next/link";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";
import { resolveStoreScope } from "@/lib/scope";
import { prisma } from "@/lib/prisma";
import { dayBounds, monthBounds, sameDayBounds, findVisits, yen, visitTotal, pctDelta, visitServiceTotal } from "@/lib/analytics";
import { jstParts } from "@/lib/date";
import Topbar from "../Topbar";
import SalesFilters from "./SalesFilters";
import NewSaleForm from "./NewSaleForm";
import VisitsTable from "./VisitsTable";
import NewExpenseForm from "./NewExpenseForm";
import ExpensesTable from "./ExpensesTable";
import MonthlySalesExport from "./MonthlySalesExport";
import MonthlyGoalBanner from "./MonthlyGoalBanner";
import { paymentTotals } from "@/lib/paymentTotals";

const ROLE_LABEL: Record<string, string> = { ACCOUNTANT: "リベ大・閲覧専用", OWNER: "オーナー全権限", MANAGER: "マネージャー権限", STAFF: "スタッフ権限" };
const GENDER_LABEL: Record<string, string> = { male: "男性", female: "女性", other: "その他" };
const PAYMENT_LABEL: Record<string, string> = { cash: "現金", credit: "クレジット" };
const timeLabel = (d: Date) => {
  const p = jstParts(d);
  return `${String(p.hours).padStart(2, "0")}:${String(p.minutes).padStart(2, "0")}`;
};

function genderBreakdown(visits: { customer: { id: string; gender: string | null } }[]) {
  const seen = new Map<string, string | null>();
  for (const v of visits) seen.set(v.customer.id, v.customer.gender);
  const counts = new Map<string, number>();
  for (const gender of seen.values()) {
    const key = gender ?? "unknown";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return { customerCount: seen.size, counts };
}

function periodBounds(period: string, now: Date) {
  if (period === "today") return dayBounds(now, 0);
  if (period === "week") {
    const end = dayBounds(now, 1).start;
    const start = dayBounds(now, -6).start;
    return { start, end };
  }
  if (period === "lastmonth") return monthBounds(now, -1);
  return monthBounds(now, 0);
}

export default async function SalesPage({
  searchParams,
}: {
  searchParams: Promise<{ store?: string; period?: string; staff?: string }>;
}) {
  const session = await requireSession({ allowAccountant: true });
  if (!session) redirect("/");

  const sp = await searchParams;
  const { storeId, store } = await resolveStoreScope(session, sp.store);
  const scopeLabel = store ? store.name : "全店舗";
  const period = sp.period ?? "month";
  const { start, end } = periodBounds(period, new Date());

  const today = dayBounds(new Date(), 0);
  const lastYearToday = sameDayBounds(new Date(), -1);

  const [visits, allStores, allStaff, allCustomers, todayVisits, lastYearTodayVisits, allMenuItems, expenses] = await Promise.all([
    findVisits({ storeId, staffId: sp.staff || undefined, date: { gte: start, lt: end } }),
    prisma.store.findMany({ where: { kind: { not: "VINTAGE" } }, orderBy: { createdAt: "asc" } }),
    prisma.staff.findMany({
      where: { storeId: storeId ?? undefined, active: true, role: { not: "OWNER" }, store: { kind: { not: "VINTAGE" } } },
      orderBy: { name: "asc" },
    }),
    session.role === "ACCOUNTANT" ? Promise.resolve([]) : prisma.customer.findMany({ where: { storeId: storeId ?? undefined, active: true }, orderBy: { name: "asc" } }),
    findVisits({ storeId, date: { gte: today.start, lt: today.end } }),
    findVisits({ storeId, date: { gte: lastYearToday.start, lt: lastYearToday.end } }),
    prisma.menuItem.findMany({ where: { storeId: storeId ?? undefined, active: true }, orderBy: { sortOrder: "asc" } }),
    prisma.expense.findMany({ where: { storeId: storeId ?? undefined, date: { gte: start, lt: end } }, orderBy: { date: "desc" } }),
  ]);

  const todayExpenses = expenses.filter((e) => e.date >= today.start && e.date < today.end);
  const todayExpenseTotal = todayExpenses.reduce((a, e) => a + e.amount, 0);
  const totalExpenseAmount = expenses.reduce((a, e) => a + e.amount, 0);

  const couponMenus = allMenuItems.filter((m) => m.type === "service");
  const menuMenus = allMenuItems.filter((m) => m.type === "menu");
  const productMenus = allMenuItems.filter((m) => m.type === "product");

  const staffOptions = allStaff.map((s) => ({ id: s.id, name: s.name }));
  const totalAmount = visits.reduce((a, v) => a + visitTotal(v), 0);
  const todayTotal = todayVisits.reduce((a, v) => a + visitTotal(v), 0);
  const todayPayments = paymentTotals(todayVisits);
  const periodPayments = paymentTotals(visits);
  // 技術売上はポイント込み。ポイントは技術売上の内訳として表示し、合計には再加算しない。
  const todayServiceTotal = todayVisits.reduce((a, v) => a + visitServiceTotal(v), 0);
  const todayProductTotal = todayVisits.reduce((a, v) => a + (v.productAmount ?? 0), 0);
  const todayPointTotal = todayVisits.reduce((a, v) => a + (v.pointAmount ?? 0), 0);
  const { customerCount: todayCustomerCount, counts: todayGenderCounts } = genderBreakdown(todayVisits);
  const lastYearTodayTotal = lastYearTodayVisits.reduce((a, v) => a + visitTotal(v), 0);
  const yoyTodayDelta = pctDelta(todayTotal, lastYearTodayTotal);
  const lastYearTodayParts = jstParts(lastYearToday.start);
  const lastYearDateLabel = `${lastYearTodayParts.year}/${String(lastYearTodayParts.month + 1).padStart(2, "0")}/${String(lastYearTodayParts.date).padStart(2, "0")}`;

  return (
    <>
      <Topbar title="売上" scopeLabel={scopeLabel} roleLabel={ROLE_LABEL[session.role!]} />
      <div className="view">
        <MonthlyGoalBanner storeId={storeId} />
        <MonthlySalesExport initialMonth={`${jstParts().year}-${String(jstParts().month + 1).padStart(2, "0")}`} storeSlug={sp.store} scopeLabel={scopeLabel} />
        {session.role !== "ACCOUNTANT" && <>
        <NewSaleForm
          isOwner={session.role === "OWNER"}
          fixedStoreId={storeId}
          stores={allStores.map((s) => ({ id: s.id, name: s.name, colorKey: s.colorKey, kind: s.kind }))}
          customers={allCustomers.map((c) => ({ id: c.id, name: c.name, kana: c.kana, storeId: c.storeId }))}
          couponMenus={couponMenus}
          menuMenus={menuMenus}
          productMenus={productMenus}
        />

        <NewExpenseForm
          isOwner={session.role === "OWNER"}
          fixedStoreId={storeId}
          stores={allStores.map((s) => ({ id: s.id, name: s.name }))}
        />

        </>}
        <div className="card card-pad" style={{ marginBottom: 16 }}>
          <div className="card-title">本日のまとめ</div>
          <div className="card-sub">{scopeLabel}</div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 4 }}>
            <div className="field">
              <div className="field-label">客数</div>
              <div className="field-value">
                {todayCustomerCount}名
                {todayGenderCounts.size > 0 && (
                  <span style={{ fontWeight: 400, color: "var(--text-dim)", fontSize: 12 }}>
                    {" "}
                    （
                    {[...todayGenderCounts.entries()]
                      .map(([g, c]) => `${GENDER_LABEL[g] ?? "不明"} ${c}`)
                      .join("・")}
                    ）
                  </span>
                )}
              </div>
            </div>
            <div className="field">
              <div className="field-label">技術売上合計（ポイント含む）</div>
              <div className="field-value">{yen(todayServiceTotal)}</div>
              {todayPointTotal !== 0 && (
                <div style={{ color: "var(--text-dim)", fontSize: 12, marginTop: 2 }}>うちポイント {yen(todayPointTotal)}</div>
              )}
            </div>
            <div className="field">
              <div className="field-label">商品売上合計</div>
              <div className="field-value">{yen(todayProductTotal)}</div>
            </div>
          </div>

          <div className="card-sub" style={{ marginTop: 10 }}>
            合計 <strong style={{ color: "var(--text)" }}>{yen(todayTotal)}</strong>（{todayVisits.length}件）
            <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", marginTop: 6 }}>
              <span>現金売上（技術＋店販・ポイント除く） <strong>{yen(todayPayments.cash)}</strong></span>
              <span>クレジット売上（技術＋店販・ポイント除く） <strong>{yen(todayPayments.credit)}</strong></span>
              {todayPayments.unknown !== 0 && <span>支払方法未登録 {yen(todayPayments.unknown)}</span>}
            </div>
            <span style={{ marginLeft: 10 }}>
              去年の同じ日（{lastYearDateLabel}）は {yen(lastYearTodayTotal)}
              {lastYearTodayTotal > 0 && (
                <span className={yoyTodayDelta.dir === "down" ? "down" : "up"} style={{ marginLeft: 6 }}>
                  {yoyTodayDelta.dir === "down" ? "▼" : "▲"} {yoyTodayDelta.pct.toFixed(1)}%
                </span>
              )}
            </span>
          </div>

          {todayVisits.length === 0 ? (
            <div className="card-sub">本日の登録はまだありません。</div>
          ) : (
            <div>
              {todayVisits.map((v) => (
                <div className="list-row" key={v.id}>
                  <div className="grow">
                    <div className="title">
                      {session.role === "ACCOUNTANT" ? <span>{v.customer.name} 様</span> : <Link href={{ pathname: "/karte", query: { store: v.store.slug, customer: v.customer.id } }} style={{ color: "var(--text)", textDecoration: "underline", textUnderlineOffset: 3 }} title="カルテを開く">
                        {v.customer.name} 様
                      </Link>}・{v.menuName || "店販のみ"}
                      {v.productName ? `＋店販：${v.productName}` : ""}
                      {v.pointAmount ? `＋ポイント${yen(v.pointAmount)}` : ""}
                    </div>
                    <div className="meta">
                      {timeLabel(v.date)}・担当 {v.staff.name}
                      {v.paymentMethod ? `・${PAYMENT_LABEL[v.paymentMethod] ?? v.paymentMethod}` : ""}
                      {v.memo ? `・${v.memo}` : ""}
                    </div>
                  </div>
                  <div className="amount">{yen(visitTotal(v))}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="filters">
          <SalesFilters staffOptions={staffOptions} />
          <div style={{ flex: 1 }} />
          <span className="card-sub" style={{ margin: 0 }}>
            合計 <strong style={{ color: "var(--text)" }}>{yen(totalAmount)}</strong>（{visits.length}件）
            <span style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", marginTop: 6 }}>
              <span>現金売上（技術＋店販・ポイント除く） <strong>{yen(periodPayments.cash)}</strong></span>
              <span>クレジット売上（技術＋店販・ポイント除く） <strong>{yen(periodPayments.credit)}</strong></span>
              {periodPayments.unknown !== 0 && <span>支払方法未登録 {yen(periodPayments.unknown)}</span>}
            </span>
          </span>
        </div>

        <div className="card" style={{ marginTop: 0 }}>
          <VisitsTable visits={session.role === "ACCOUNTANT" ? visits.map(v => ({ id: v.id, date: v.date, menuName: v.menuName, amount: v.amount, category: v.category, productName: v.productName, productAmount: v.productAmount, pointAmount: v.pointAmount, paymentMethod: v.paymentMethod, memo: null, store: { slug: v.store.slug, name: v.store.name, colorKey: v.store.colorKey, kind: v.store.kind }, staff: { name: v.staff.name }, customer: { id: v.customer.id, name: v.customer.name } })) : visits} canEdit={session.role !== "ACCOUNTANT"} />
        </div>

        <div className="card card-pad" style={{ marginTop: 24, marginBottom: 16 }}>
          <div className="card-title">本日の経費</div>
          <div className="card-sub">{scopeLabel}</div>

          {todayExpenses.length === 0 ? (
            <div className="card-sub">本日の登録はまだありません。</div>
          ) : (
            <div>
              {todayExpenses.map((e) => (
                <div className="list-row" key={e.id}>
                  <div className="grow">
                    <div className="title">{e.category}</div>
                    <div className="meta">{e.memo || ""}</div>
                  </div>
                  <div className="amount">{yen(e.amount)}</div>
                </div>
              ))}
            </div>
          )}

          <div className="card-sub" style={{ marginTop: 10 }}>
            合計 <strong style={{ color: "var(--text)" }}>{yen(todayExpenseTotal)}</strong>（{todayExpenses.length}件）
          </div>
        </div>

        <div className="filters">
          <span className="card-sub" style={{ margin: 0 }}>
            経費合計 <strong style={{ color: "var(--text)" }}>{yen(totalExpenseAmount)}</strong>（{expenses.length}件）
          </span>
        </div>

        <div className="card" style={{ marginTop: 0 }}>
          <ExpensesTable expenses={expenses} canEdit={session.role !== "ACCOUNTANT"} />
        </div>
      </div>
    </>
  );
}
