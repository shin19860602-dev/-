import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";
import { resolveStoreScope } from "@/lib/scope";
import { prisma } from "@/lib/prisma";
import { dayBounds, monthBounds, yearToDateBounds, pctDelta, repeatRate, findVisits, yen, visitTotal, visitServiceTotal, summarizeVisits } from "@/lib/analytics";
import { jstParts, jstDate } from "@/lib/date";
import { serviceTotalsByCategory } from "@/lib/categories";
import Topbar from "../Topbar";
import LineChart from "../charts/LineChart";
import BarList from "../charts/BarList";
import ComparisonBars from "../charts/ComparisonBars";
import SummaryStats from "../SummaryStats";
import MonthSelect from "../MonthSelect";

const ROLE_LABEL: Record<string, string> = { ACCOUNTANT: "リベ大・閲覧専用", OWNER: "オーナー全権限", MANAGER: "マネージャー権限", STAFF: "スタッフ権限" };
const timeLabel = (d: Date) => {
  const p = jstParts(d);
  return `${String(p.hours).padStart(2, "0")}:${String(p.minutes).padStart(2, "0")}`;
};

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ store?: string; month?: string }> }) {
  const session = await requireSession({ allowAccountant: true });
  if (!session) redirect("/");

  const sp = await searchParams;
  const { storeId, store } = await resolveStoreScope(session, sp.store);
  const scopeLabel = store ? store.name : "全店舗";

  const now = new Date();
  const today = dayBounds(now, 0);
  const yesterday = dayBounds(now, -1);
  const thisMonth = monthBounds(now, 0);
  const lastMonth = monthBounds(now, -1);
  const sixMonthsAgo = monthBounds(now, -5);
  const lastYearSameMonth = monthBounds(now, -12);
  const yearToDate = yearToDateBounds(now, 0);
  const lastYearToDate = yearToDateBounds(now, -1);

  // 月次まとめ：過去の任意の月を選んで見られるようにする（データが無い月まで遡らない）
  const earliestVisit = await prisma.visit.aggregate({ where: { storeId: storeId ?? undefined }, _min: { date: true } });
  const earliestDate = earliestVisit._min.date ?? now;
  const nowJst = jstParts(now);
  const earliestJst = jstParts(earliestDate);
  const monthOptions: { value: string; label: string }[] = [];
  {
    let y = nowJst.year;
    let m = nowJst.month;
    const endY = earliestJst.year;
    const endM = earliestJst.month;
    while (y > endY || (y === endY && m >= endM)) {
      monthOptions.push({ value: `${y}-${String(m + 1).padStart(2, "0")}`, label: `${y}年${m + 1}月` });
      m -= 1;
      if (m < 0) {
        m = 11;
        y -= 1;
      }
    }
  }
  const defaultMonthValue = `${nowJst.year}-${String(nowJst.month + 1).padStart(2, "0")}`;
  const selectedMonthValue = sp.month && monthOptions.some((o) => o.value === sp.month) ? sp.month : defaultMonthValue;
  const [selYear, selMonth] = selectedMonthValue.split("-").map(Number);
  const selectedBase = jstDate(selYear, selMonth - 1, 1);
  const summaryMonth = monthBounds(selectedBase, 0);
  const summaryCompareMonth = monthBounds(selectedBase, -12);

  const lastYearTrendStart = monthBounds(now, -17).start;
  const lastYearTrendEnd = monthBounds(now, -12).end;

  const [
    todayVisits,
    yesterdayVisits,
    thisMonthVisits,
    lastMonthVisits,
    thisYearVisits,
    lastYearToDateVisits,
    repeatThis,
    repeatLast,
    allStores,
    trendRows,
    lastYearTrendRows,
    summaryMonthVisits,
    summaryCompareVisits,
  ] = await Promise.all([
    findVisits({ storeId, date: { gte: today.start, lt: today.end } }),
    findVisits({ storeId, date: { gte: yesterday.start, lt: yesterday.end } }),
    findVisits({ storeId, date: { gte: thisMonth.start, lt: thisMonth.end } }),
    findVisits({ storeId, date: { gte: lastMonth.start, lt: lastMonth.end } }),
    findVisits({ storeId, date: { gte: yearToDate.start, lt: yearToDate.end } }),
    findVisits({ storeId, date: { gte: lastYearToDate.start, lt: lastYearToDate.end } }),
    repeatRate(storeId, thisMonth.start, thisMonth.end),
    repeatRate(storeId, lastMonth.start, lastMonth.end),
    prisma.store.findMany({ where: { kind: { not: "VINTAGE" } }, orderBy: { createdAt: "asc" } }),
    prisma.visit.findMany({
      where: { storeId, date: { gte: sixMonthsAgo.start, lt: thisMonth.end } },
      select: { storeId: true, amount: true, productAmount: true, pointAmount: true, paymentMethod: true, date: true },
    }),
    prisma.visit.findMany({
      where: { storeId, date: { gte: lastYearTrendStart, lt: lastYearTrendEnd } },
      select: { amount: true, productAmount: true, pointAmount: true, date: true },
    }),
    findVisits({ storeId, date: { gte: summaryMonth.start, lt: summaryMonth.end } }),
    findVisits({ storeId, date: { gte: summaryCompareMonth.start, lt: summaryCompareMonth.end } }),
  ]);

  const selectedMonthExpenses = await prisma.expense.findMany({
    where: { storeId: storeId ?? undefined, date: { gte: summaryMonth.start, lt: summaryMonth.end } },
    select: { date: true, amount: true, category: true },
  });
  const selectedMonthExpenseTotal = selectedMonthExpenses.reduce((a, e) => a + e.amount, 0);

  const monthSummary = summarizeVisits(summaryMonthVisits);
  const monthCompareSummary = summarizeVisits(summaryCompareVisits);
  const yearSummary = summarizeVisits(thisYearVisits);
  const yearCompareSummary = summarizeVisits(lastYearToDateVisits);

  const sum = (rows: { amount: number; productAmount?: number | null }[]) => rows.reduce((a, v) => a + visitTotal(v), 0);
  const todayRevenue = sum(todayVisits);
  const yesterdayRevenue = sum(yesterdayVisits);
  const monthRevenue = sum(thisMonthVisits);
  const lastMonthRevenue = sum(lastMonthVisits);

  const todayDelta = pctDelta(todayRevenue, yesterdayRevenue);
  const monthDelta = pctDelta(monthRevenue, lastMonthRevenue);
  const visitsDelta = pctDelta(thisMonthVisits.length, lastMonthVisits.length);
  const repeatDeltaPt = repeatThis - repeatLast;

  // 今月の客単価（来店1件あたり・ポイント込み）。分析画面の客単価と同じ数え方
  const thisMonthSummary = summarizeVisits(thisMonthVisits);
  const lastMonthSummary = summarizeVisits(lastMonthVisits);
  const unitPriceCards = [
    { label: "今月の客単価（技術）", value: thisMonthSummary.serviceAvg, delta: pctDelta(thisMonthSummary.serviceAvg, lastMonthSummary.serviceAvg) },
    { label: "今月の客単価（総額）", value: thisMonthSummary.totalAvg, delta: pctDelta(thisMonthSummary.totalAvg, lastMonthSummary.totalAvg) },
  ];

  // カテゴリ別売上構成比（売上登録時に選んだ分類ごと。技術売上はポイント込み。店販は別項目として合算する）
  const categoryTotals = serviceTotalsByCategory(thisMonthVisits);
  const categoryProductTotal = thisMonthVisits.reduce((a, v) => a + (v.productAmount ?? 0), 0);
  if (categoryProductTotal > 0) categoryTotals.set("店販", categoryProductTotal);
  const categoryTotalSum = [...categoryTotals.values()].reduce((a, v) => a + v, 0) || 1;
  const categoryBars = [...categoryTotals.entries()]
    .map(([key, value]) => ({ key, label: key, color: "var(--accent)", value }))
    .sort((a, b) => b.value - a.value);

  // 店舗別 今月売上（全店舗表示のときのみ）
  const storeBars = !storeId
    ? allStores.map((s) => ({
        key: s.id,
        label: s.name,
        color: `var(--store-${s.colorKey})`,
        value: thisMonthVisits.filter((v) => v.storeId === s.id).reduce((a, v) => a + visitTotal(v), 0),
      }))
    : [];

  // 月次売上推移（過去6ヶ月・万円）
  const monthLabels: { label: string; start: Date; end: Date }[] = [];
  for (let i = 5; i >= 0; i--) {
    const b = monthBounds(now, -i);
    monthLabels.push({ label: `${jstParts(b.start).month + 1}月`, start: b.start, end: b.end });
  }
  const trendTargets = storeId ? allStores.filter((s) => s.id === storeId) : allStores;
  const trendSeries = trendTargets.map((s) => ({
    key: s.id,
    label: s.name,
    color: `var(--store-${s.colorKey})`,
    values: monthLabels.map(
      (m) => trendRows.filter((r) => r.storeId === s.id && r.date >= m.start && r.date < m.end).reduce((a, r) => a + visitTotal(r), 0) / 10000
    ),
  }));

  // 月次売上推移の前年比較（技術（ポイント込み）・商品を分けて、過去6ヶ月それぞれ去年同月と比べる）
  const monthOffsets = [5, 4, 3, 2, 1, 0];
  const serviceThisYearByMonth = monthLabels.map((m) =>
    trendRows.filter((r) => r.date >= m.start && r.date < m.end).reduce((a, r) => a + visitServiceTotal(r), 0)
  );
  const productThisYearByMonth = monthLabels.map((m) =>
    trendRows.filter((r) => r.date >= m.start && r.date < m.end).reduce((a, r) => a + (r.productAmount ?? 0), 0)
  );
  const serviceLastYearByMonth = monthOffsets.map((off) => {
    const b = monthBounds(now, -off - 12);
    return lastYearTrendRows.filter((r) => r.date >= b.start && r.date < b.end).reduce((a, r) => a + visitServiceTotal(r), 0);
  });
  const productLastYearByMonth = monthOffsets.map((off) => {
    const b = monthBounds(now, -off - 12);
    return lastYearTrendRows.filter((r) => r.date >= b.start && r.date < b.end).reduce((a, r) => a + (r.productAmount ?? 0), 0);
  });

  // 日次売上推移（選択した月・曜日つき・前年同日比較）
  const WEEKDAY_JA = ["日", "月", "火", "水", "木", "金", "土"];
  const daysInSelectedMonth = Math.round((summaryMonth.end.getTime() - summaryMonth.start.getTime()) / 86400000);
  const dailyLabels: string[] = [];
  const dailyDateLabels: string[] = [];
  const dailyWeekday: string[] = [];
  const dailyCustomerCounts: number[] = [];
  const dailyThisYear: number[] = [];
  const dailyLastYear: number[] = [];
  const dailyExpense: number[] = [];
  const dailyTechCash: number[] = [];
  const dailyTechCredit: number[] = [];
  const dailyTechPoint: number[] = [];
  const dailyProductCash: number[] = [];
  const dailyProductCredit: number[] = [];
  const dailyExpensePurchase: number[] = [];
  const dailyExpenseSupplies: number[] = [];
  const dailyExpenseParking: number[] = [];
  const dailyExpenseHPB: number[] = [];
  const dailyExpenseUtilities: number[] = [];
  const dailyExpenseOther: number[] = [];
  for (let d = 1; d <= daysInSelectedMonth; d++) {
    const dayStart = jstDate(selYear, selMonth - 1, d);
    const dayEnd = jstDate(selYear, selMonth - 1, d + 1);
    const weekday = WEEKDAY_JA[jstParts(dayStart).day];
    dailyLabels.push(`${d}(${weekday})`);
    dailyDateLabels.push(`${selMonth}/${d}`);
    dailyWeekday.push(weekday);
    const dayVisits = summaryMonthVisits.filter((r) => r.date >= dayStart && r.date < dayEnd);
    dailyCustomerCounts.push(new Set(dayVisits.filter((visit) => visit.customer.active).map((visit) => visit.customerId)).size);
    dailyThisYear.push(dayVisits.reduce((a, r) => a + visitTotal(r), 0));
    dailyTechCash.push(dayVisits.filter((r) => r.paymentMethod === "cash").reduce((a, r) => a + r.amount, 0));
    dailyTechCredit.push(dayVisits.filter((r) => r.paymentMethod === "credit").reduce((a, r) => a + r.amount, 0));
    dailyTechPoint.push(dayVisits.reduce((a, r) => a + (r.pointAmount ?? 0), 0));
    dailyProductCash.push(dayVisits.filter((r) => r.paymentMethod === "cash").reduce((a, r) => a + (r.productAmount ?? 0), 0));
    dailyProductCredit.push(dayVisits.filter((r) => r.paymentMethod === "credit").reduce((a, r) => a + (r.productAmount ?? 0), 0));

    const dayExpenses = selectedMonthExpenses.filter((e) => e.date >= dayStart && e.date < dayEnd);
    dailyExpense.push(dayExpenses.reduce((a, e) => a + e.amount, 0));
    dailyExpensePurchase.push(dayExpenses.filter((e) => e.category === "仕入").reduce((a, e) => a + e.amount, 0));
    dailyExpenseSupplies.push(dayExpenses.filter((e) => e.category === "消耗品").reduce((a, e) => a + e.amount, 0));
    dailyExpenseParking.push(dayExpenses.filter((e) => e.category === "駐車場").reduce((a, e) => a + e.amount, 0));
    dailyExpenseHPB.push(dayExpenses.filter((e) => e.category === "HPB").reduce((a, e) => a + e.amount, 0));
    dailyExpenseUtilities.push(dayExpenses.filter((e) => e.category === "光熱費").reduce((a, e) => a + e.amount, 0));
    dailyExpenseOther.push(dayExpenses.filter((e) => e.category === "その他").reduce((a, e) => a + e.amount, 0));

    const lastYearDayStart = jstDate(selYear - 1, selMonth - 1, d);
    const lastYearDayEnd = jstDate(selYear - 1, selMonth - 1, d + 1);
    dailyLastYear.push(
      summaryCompareVisits.filter((r) => r.date >= lastYearDayStart && r.date < lastYearDayEnd).reduce((a, r) => a + visitTotal(r), 0)
    );
  }

  const recentUpdates = thisMonthVisits.slice(0, 4);

  return (
    <>
      <Topbar title="ダッシュボード" scopeLabel={scopeLabel} roleLabel={ROLE_LABEL[session.role!]} />
      <div className="view">
        <div className="kpi-row kpi-row-six">
          <div className="card kpi">
            <div className="kpi-label">本日の売上{!storeId ? "（全店）" : ""}</div>
            <div className="kpi-value">{yen(todayRevenue)}</div>
            <span className={`kpi-delta ${todayDelta.dir === "down" ? "down" : "up"}`}>
              {todayDelta.dir === "down" ? "▼" : "▲"} {todayDelta.pct.toFixed(1)}% 前日比
            </span>
          </div>
          <div className="card kpi">
            <div className="kpi-label">今月の売上{!storeId ? "（全店）" : ""}</div>
            <div className="kpi-value">{yen(monthRevenue)}</div>
            <span className={`kpi-delta ${monthDelta.dir === "down" ? "down" : "up"}`}>
              {monthDelta.dir === "down" ? "▼" : "▲"} {monthDelta.pct.toFixed(1)}% 前月比
            </span>
          </div>
          <div className="card kpi">
            <div className="kpi-label">今月の来店数</div>
            <div className="kpi-value">
              {thisMonthVisits.length}
              <span style={{ fontSize: 14, fontWeight: 700, color: "var(--text-dim)" }}>件</span>
            </div>
            <span className={`kpi-delta ${visitsDelta.dir === "down" ? "down" : "up"}`}>
              {visitsDelta.dir === "down" ? "▼" : "▲"} {visitsDelta.pct.toFixed(1)}% 前月比
            </span>
          </div>
          <div className="card kpi">
            <div className="kpi-label">顧客リピート率</div>
            <div className="kpi-value">
              {repeatThis.toFixed(1)}
              <span style={{ fontSize: 14, fontWeight: 700, color: "var(--text-dim)" }}>%</span>
            </div>
            <span className={`kpi-delta ${repeatDeltaPt < 0 ? "down" : "up"}`}>
              {repeatDeltaPt < 0 ? "▼" : "▲"} {Math.abs(repeatDeltaPt).toFixed(1)}pt 前月比
            </span>
          </div>
          {unitPriceCards.map((card) => (
            <div className="card kpi" key={card.label}>
              <div className="kpi-label">{card.label}</div>
              <div className="kpi-value">{yen(card.value)}</div>
              <span className={`kpi-delta ${card.delta.dir === "down" ? "down" : "up"}`}>
                {card.delta.dir === "down" ? "▼" : "▲"} {card.delta.pct.toFixed(1)}% 前月比
              </span>
            </div>
          ))}
        </div>

        <div className="grid-2">
          <div className="card card-pad">
            <div className="card-title">月次売上推移（{storeId ? scopeLabel : "店舗別"}・過去6ヶ月）</div>
            <div className="card-sub">単位：万円</div>
            <LineChart
              categories={monthLabels.map((m) => m.label)}
              series={trendSeries}
              unit="万円"
              valueFormatter={(v) => v.toFixed(0)}
            />
          </div>

          <div className="card card-pad">
            <div className="card-title">カテゴリ別売上構成比（今月・{scopeLabel}）</div>
            <div className="card-sub">売上登録時に選んだ分類の内訳（2つ選んだ売上は半分ずつ）</div>
            <BarList
              bars={categoryBars.map((b) => ({ ...b, label: `${b.label} ${Math.round((b.value / categoryTotalSum) * 100)}%` }))}
              valueFormatter={yen}
            />
            {categoryBars.length === 0 && <div className="card-sub">今月の記録はまだありません。</div>}
          </div>
        </div>

        {!storeId && (
          <div className="card card-pad" style={{ marginBottom: 16 }}>
            <div className="card-title">今月の店舗別売上</div>
            <div className="card-sub">構成比</div>
            <BarList bars={storeBars} valueFormatter={yen} />
          </div>
        )}

        <div className="card card-pad" style={{ marginBottom: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <div>
              <div className="card-title">表示する月</div>
              <div className="card-sub" style={{ margin: 0 }}>
                下の日次グラフ・日別売上一覧・月次まとめに反映されます
              </div>
            </div>
            <MonthSelect options={monthOptions} current={selectedMonthValue} />
          </div>
        </div>

        <div className="card card-pad" style={{ marginBottom: 16 }}>
          <div className="card-title">日次売上推移（前年比較）</div>
          <div className="card-sub">
            {scopeLabel}・{selYear}年{selMonth}月（曜日つき・去年の同日と比較）
          </div>
          <LineChart
            categories={dailyLabels}
            series={[
              { key: "this", label: `${selYear}年`, color: "var(--accent)", values: dailyThisYear.map((v) => v / 10000) },
              { key: "last", label: `${selYear - 1}年`, color: "var(--text-faint)", values: dailyLastYear.map((v) => v / 10000) },
            ]}
            unit="万円"
            valueFormatter={(v) => v.toFixed(0)}
          />
        </div>

        <div className="card card-pad" style={{ marginBottom: 16 }}>
          <div className="card-title">日別売上一覧</div>
          <div className="card-sub">
            {scopeLabel}・{selYear}年{selMonth}月・経費合計 {yen(selectedMonthExpenseTotal)}
          </div>
          <div className="table-wrap table-scroll">
            <table>
              <thead>
                <tr>
                  <th rowSpan={2}>日付</th>
                  <th rowSpan={2}>客数</th>
                  <th colSpan={4} style={{ textAlign: "center" }}>技術売上</th>
                  <th colSpan={3} style={{ textAlign: "center" }}>商品売上</th>
                  <th colSpan={7} style={{ textAlign: "center" }}>経費</th>
                  <th rowSpan={2} style={{ textAlign: "right" }}>差引</th>
                </tr>
                <tr>
                  <th style={{ textAlign: "right" }}>現金</th>
                  <th style={{ textAlign: "right" }}>クレジット</th>
                  <th style={{ textAlign: "right" }}>ポイント</th>
                  <th style={{ textAlign: "right" }}>小計</th>
                  <th style={{ textAlign: "right" }}>現金</th>
                  <th style={{ textAlign: "right" }}>クレジット</th>
                  <th style={{ textAlign: "right" }}>小計</th>
                  <th style={{ textAlign: "right" }}>仕入</th>
                  <th style={{ textAlign: "right" }}>消耗品</th>
                  <th style={{ textAlign: "right" }}>駐車場</th>
                  <th style={{ textAlign: "right" }}>HPB</th>
                  <th style={{ textAlign: "right" }}>光熱費</th>
                  <th style={{ textAlign: "right" }}>その他</th>
                  <th style={{ textAlign: "right" }}>小計</th>
                </tr>
              </thead>
              <tbody>
                {dailyDateLabels.map((label, i) => {
                  const techSubtotal = dailyTechCash[i] + dailyTechCredit[i] + dailyTechPoint[i];
                  const productSubtotal = dailyProductCash[i] + dailyProductCredit[i];
                  const net = dailyThisYear[i] - dailyExpense[i];
                  const count = dailyCustomerCounts[i];
                  const date = [selYear, String(selMonth).padStart(2, "0"), String(i + 1).padStart(2, "0")].join("-");
                  const karteParams = new URLSearchParams({ from: date, to: date });
                  if (store) karteParams.set("store", store.slug);
                  return (
                    <tr key={label}>
                      <td data-label="日付">
                        {label}（{dailyWeekday[i]}）
                      </td>
                      <td data-label="客数" style={{ textAlign: "right" }}>
                        {count > 0 && session.role !== "ACCOUNTANT" ? (
                          <a href={`/karte?${karteParams.toString()}`} aria-label={`${date}のカルテ ${count}名`} style={{ textDecoration: "underline" }}>
                            {count}名
                          </a>
                        ) : `${count}名`}
                      </td>
                      <td data-label="技術・現金" style={{ textAlign: "right" }}>{yen(dailyTechCash[i])}</td>
                      <td data-label="技術・クレジット" style={{ textAlign: "right" }}>{yen(dailyTechCredit[i])}</td>
                      <td data-label="技術・ポイント" style={{ textAlign: "right" }}>{yen(dailyTechPoint[i])}</td>
                      <td data-label="技術・小計" style={{ textAlign: "right", fontWeight: 700 }}>{yen(techSubtotal)}</td>
                      <td data-label="商品・現金" style={{ textAlign: "right" }}>{yen(dailyProductCash[i])}</td>
                      <td data-label="商品・クレジット" style={{ textAlign: "right" }}>{yen(dailyProductCredit[i])}</td>
                      <td data-label="商品・小計" style={{ textAlign: "right", fontWeight: 700 }}>{yen(productSubtotal)}</td>
                      <td data-label="仕入" style={{ textAlign: "right" }}>{yen(dailyExpensePurchase[i])}</td>
                      <td data-label="消耗品" style={{ textAlign: "right" }}>{yen(dailyExpenseSupplies[i])}</td>
                      <td data-label="駐車場" style={{ textAlign: "right" }}>{yen(dailyExpenseParking[i])}</td>
                      <td data-label="HPB" style={{ textAlign: "right" }}>{yen(dailyExpenseHPB[i])}</td>
                      <td data-label="光熱費" style={{ textAlign: "right" }}>{yen(dailyExpenseUtilities[i])}</td>
                      <td data-label="その他" style={{ textAlign: "right" }}>{yen(dailyExpenseOther[i])}</td>
                      <td data-label="経費・小計" style={{ textAlign: "right", fontWeight: 700 }}>{yen(dailyExpense[i])}</td>
                      <td data-label="差引" style={{ textAlign: "right", fontWeight: 700 }}>{yen(net)}</td>
                    </tr>
                  );
                })}
              </tbody>
              {dailyDateLabels.length > 0 && (
                <tfoot>
                  <tr>
                    <td data-label="合計" style={{ fontWeight: 700 }}>合計</td>
                    <td data-label="延べ客数" style={{ textAlign: "right", fontWeight: 700 }}>{dailyCustomerCounts.reduce((sum, count) => sum + count, 0)}名</td>
                    <td data-label="技術・現金" style={{ textAlign: "right", fontWeight: 700 }}>{yen(dailyTechCash.reduce((a, v) => a + v, 0))}</td>
                    <td data-label="技術・クレジット" style={{ textAlign: "right", fontWeight: 700 }}>{yen(dailyTechCredit.reduce((a, v) => a + v, 0))}</td>
                    <td data-label="技術・ポイント" style={{ textAlign: "right", fontWeight: 700 }}>{yen(dailyTechPoint.reduce((a, v) => a + v, 0))}</td>
                    <td data-label="技術・小計" style={{ textAlign: "right", fontWeight: 700 }}>
                      {yen(dailyTechCash.reduce((a, v) => a + v, 0) + dailyTechCredit.reduce((a, v) => a + v, 0) + dailyTechPoint.reduce((a, v) => a + v, 0))}
                    </td>
                    <td data-label="商品・現金" style={{ textAlign: "right", fontWeight: 700 }}>{yen(dailyProductCash.reduce((a, v) => a + v, 0))}</td>
                    <td data-label="商品・クレジット" style={{ textAlign: "right", fontWeight: 700 }}>{yen(dailyProductCredit.reduce((a, v) => a + v, 0))}</td>
                    <td data-label="商品・小計" style={{ textAlign: "right", fontWeight: 700 }}>
                      {yen(dailyProductCash.reduce((a, v) => a + v, 0) + dailyProductCredit.reduce((a, v) => a + v, 0))}
                    </td>
                    <td data-label="仕入" style={{ textAlign: "right", fontWeight: 700 }}>{yen(dailyExpensePurchase.reduce((a, v) => a + v, 0))}</td>
                    <td data-label="消耗品" style={{ textAlign: "right", fontWeight: 700 }}>{yen(dailyExpenseSupplies.reduce((a, v) => a + v, 0))}</td>
                    <td data-label="駐車場" style={{ textAlign: "right", fontWeight: 700 }}>{yen(dailyExpenseParking.reduce((a, v) => a + v, 0))}</td>
                    <td data-label="HPB" style={{ textAlign: "right", fontWeight: 700 }}>{yen(dailyExpenseHPB.reduce((a, v) => a + v, 0))}</td>
                    <td data-label="光熱費" style={{ textAlign: "right", fontWeight: 700 }}>{yen(dailyExpenseUtilities.reduce((a, v) => a + v, 0))}</td>
                    <td data-label="その他" style={{ textAlign: "right", fontWeight: 700 }}>{yen(dailyExpenseOther.reduce((a, v) => a + v, 0))}</td>
                    <td data-label="経費・小計" style={{ textAlign: "right", fontWeight: 700 }}>{yen(selectedMonthExpenseTotal)}</td>
                    <td data-label="差引" style={{ textAlign: "right", fontWeight: 700 }}>
                      {yen(dailyThisYear.reduce((a, v) => a + v, 0) - selectedMonthExpenseTotal)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
            {dailyDateLabels.length === 0 && <div className="card-sub" style={{ padding: 20 }}>この月の記録はまだありません。</div>}
          </div>
        </div>

        <div className="grid-2">
          <div className="card card-pad">
            <div className="card-title">月次売上推移（前年比較・技術売上・ポイント含む）</div>
            <div className="card-sub">{scopeLabel}・過去6ヶ月</div>
            <ComparisonBars
              categories={monthLabels.map((m) => m.label)}
              current={serviceThisYearByMonth}
              previous={serviceLastYearByMonth}
              currentLabel="今年"
              previousLabel="去年"
              valueFormatter={yen}
            />
          </div>
          <div className="card card-pad">
            <div className="card-title">月次売上推移（前年比較・商品売上）</div>
            <div className="card-sub">{scopeLabel}・過去6ヶ月</div>
            <ComparisonBars
              categories={monthLabels.map((m) => m.label)}
              current={productThisYearByMonth}
              previous={productLastYearByMonth}
              currentLabel="今年"
              previousLabel="去年"
              valueFormatter={yen}
            />
          </div>
        </div>

        <div className="grid-2">
          <div className="card card-pad">
            <div className="card-title">最近のカルテ更新</div>
            <div className="card-sub">直近の来店・記録</div>
            {recentUpdates.length === 0 && <div className="card-sub">今月の記録はまだありません。</div>}
            {recentUpdates.map((v) => (
              <div className="list-row" key={v.id}>
                <div className="grow">
                  <div className="title">{v.customer.name} 様</div>
                  <div className="meta">
                    {v.menuName}
                    {v.productName ? `＋店販：${v.productName}` : ""}・担当 {v.staff.name}（{v.store.name}）
                  </div>
                </div>
                <div className="meta">{timeLabel(v.date)}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="card card-pad" style={{ marginBottom: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <div>
              <div className="card-title">月次まとめ</div>
              <div className="card-sub">
                {scopeLabel}・{selYear}年{selMonth}月（対 去年同月）
              </div>
            </div>
            <MonthSelect options={monthOptions} current={selectedMonthValue} />
          </div>
          <SummaryStats summary={monthSummary} compare={monthCompareSummary} />
          <div style={{ marginTop: 16 }}>
            <ComparisonBars
              categories={["技術売上", "商品売上", "合計"]}
              current={[monthSummary.serviceTotal, monthSummary.productTotal, monthSummary.total]}
              previous={[monthCompareSummary.serviceTotal, monthCompareSummary.productTotal, monthCompareSummary.total]}
              currentLabel={`${selYear}年${selMonth}月`}
              previousLabel="去年同月"
              valueFormatter={yen}
            />
          </div>
        </div>

        <div className="card card-pad" style={{ marginBottom: 16 }}>
          <div className="card-title">年間まとめ</div>
          <div className="card-sub">
            {scopeLabel}・{nowJst.year}年1月〜本日（対 去年同期間）
          </div>
          <SummaryStats summary={yearSummary} compare={yearCompareSummary} />
          <div style={{ marginTop: 16 }}>
            <ComparisonBars
              categories={["技術売上", "商品売上", "合計"]}
              current={[yearSummary.serviceTotal, yearSummary.productTotal, yearSummary.total]}
              previous={[yearCompareSummary.serviceTotal, yearCompareSummary.productTotal, yearCompareSummary.total]}
              currentLabel="今年"
              previousLabel="去年同期間"
              valueFormatter={yen}
            />
          </div>
        </div>
      </div>
    </>
  );
}
