import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";
import { resolveStoreScope } from "@/lib/scope";
import { prisma } from "@/lib/prisma";
import { jstParts } from "@/lib/date";
import { calcYearEnd, parseYearEndInput, yearEndSalaryMonths, type YearEndTotals } from "@/lib/yearEndAdjustment";
import Topbar from "../../Topbar";
import SettingsTabs from "../../SettingsTabs";
import YearEndForm from "./YearEndForm";

const FIRST_YEAR = 2026; // 令和8年分の税制で作っているため、それより前は出さない

// 年末調整（オーナー専用）：1年分の給料を集計し、控除を入れて年税額と過不足を出す
export default async function YearEndPage({ searchParams }: { searchParams: Promise<{ store?: string; year?: string }> }) {
  const session = await requireSession();
  if (!session) redirect("/");
  if (session.role !== "OWNER") redirect("/payroll");

  const sp = await searchParams;
  const { storeId, store } = await resolveStoreScope(session, sp.store);
  const scopeLabel = store ? store.name : "全店舗";

  const nowYear = jstParts(new Date()).year;
  const years = [];
  for (let y = Math.max(FIRST_YEAR, nowYear); y >= FIRST_YEAR; y--) years.push(y);
  const requested = Number(sp.year);
  const year = years.includes(requested) ? requested : years[0];
  const months = yearEndSalaryMonths(year);

  const staffList = await prisma.staff.findMany({
    where: {
      storeId: storeId ?? undefined,
      role: { not: "OWNER" },
      store: { kind: { not: "VINTAGE" } },
      OR: [{ active: true }, { salaries: { some: { yearMonth: { in: months } } } }],
    },
    include: { store: true },
    orderBy: [{ storeId: "asc" }, { role: "asc" }, { hireDate: "asc" }],
  });
  const ids = staffList.map((s) => s.id);
  const [salaries, saved] = await Promise.all([
    prisma.salary.findMany({ where: { staffId: { in: ids }, yearMonth: { in: months } } }),
    prisma.yearEndAdjustment.findMany({ where: { staffId: { in: ids }, year } }),
  ]);
  const savedByStaff = new Map(saved.map((r) => [r.staffId, r]));

  const totalsByStaff = new Map<string, YearEndTotals>();
  for (const s of salaries) {
    const t = totalsByStaff.get(s.staffId) ?? { pay: 0, employmentInsurance: 0, incomeTax: 0, months: 0 };
    t.pay += s.baseSalary + s.serviceCommission + s.productCommission + s.specialAllowance;
    t.employmentInsurance += s.employmentInsurance;
    t.incomeTax += s.incomeTax;
    t.months += 1;
    totalsByStaff.set(s.staffId, t);
  }

  const monthLabel = (ym: string) => `${Number(ym.slice(0, 4))}年${Number(ym.slice(5))}月分`;

  return (
    <>
      <Topbar title="設定・年末調整" scopeLabel={scopeLabel} roleLabel="オーナー全権限" />
      <div className="view">
        <SettingsTabs isOwner />

        <div className="card card-pad" style={{ marginBottom: 16 }}>
          <div className="card-title">{year}年分の年末調整</div>
          <div className="card-sub">
            {year}年中に支払った給料（{monthLabel(months[0])}〜{monthLabel(months[11])}・翌月10日払い）を合計し、スタッフが出した申告書の控除を入れて1年分の所得税を計算します。
            源泉徴収した所得税との差が、返す額（還付）または追加で引く額（徴収）です。
          </div>
          <div className="card-sub">
            令和8年分の改正（給与所得控除の最低74万円・基礎控除の最大104万円）で計算しています。税金の計算なので、最後は必ず税理士さんに確認してください。
            給料が保存されていない月は0円として数えます。
          </div>
          {years.length > 1 && (
            <form method="get" style={{ marginTop: 8 }}>
              {sp.store && <input type="hidden" name="store" value={sp.store} />}
              <select name="year" defaultValue={year} className="field-input" style={{ width: "auto" }}>
                {years.map((y) => (
                  <option key={y} value={y}>{y}年分</option>
                ))}
              </select>
              <button className="btn-ghost" type="submit" style={{ marginLeft: 8 }}>表示</button>
            </form>
          )}
        </div>

        <div className="card card-pad" style={{ marginBottom: 16 }}>
          {staffList.map((s) => {
            const totals = totalsByStaff.get(s.id) ?? { pay: 0, employmentInsurance: 0, incomeTax: 0, months: 0 };
            const row = savedByStaff.get(s.id);
            const input = parseYearEndInput(row?.input);
            const result = calcYearEnd(totals, input);
            return (
              <YearEndForm
                key={`${s.id}-${year}-${row?.updatedAt.toISOString() ?? "new"}`}
                staffId={s.id}
                staffName={s.name}
                storeName={s.store?.name ?? ""}
                year={year}
                saved={!!row}
                totals={totals}
                input={input}
                result={result}
              />
            );
          })}
          {staffList.length === 0 && <div className="card-sub" style={{ padding: "16px 0" }}>この店舗にはまだスタッフが登録されていません。</div>}
        </div>
      </div>
    </>
  );
}
