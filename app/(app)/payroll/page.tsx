import Link from "next/link";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";
import { resolveStoreScope } from "@/lib/scope";
import { prisma } from "@/lib/prisma";
import { yen, visitServiceTotal } from "@/lib/analytics";
import { jstParts, jstDate } from "@/lib/date";
import { salaryGross, salaryDeduction, salaryNet, paymentDateLabel } from "@/lib/payroll";
import { hasSalarySetting } from "@/lib/payrollRules";
import { draftSalary } from "@/lib/payrollDraft";
import { loadSalarySettings, type EffectiveSalarySetting } from "@/lib/salarySettings";
import Topbar from "../Topbar";
import SettingsTabs from "../SettingsTabs";
import MonthSelect from "../MonthSelect";
import SalaryRow from "./SalaryRow";
import PayrollPasswordGate from "./PayrollPasswordGate";

const ROLE_LABEL: Record<string, string> = { ACCOUNTANT: "リベ大・閲覧専用", OWNER: "オーナー全権限", MANAGER: "マネージャー権限", STAFF: "スタッフ権限" };

export default async function PayrollPage({ searchParams }: { searchParams: Promise<{ store?: string; month?: string }> }) {
  const session = await requireSession({ allowAccountant: true });
  if (!session) redirect("/");

  const canEdit = session.role === "OWNER";

  const sp = await searchParams;
  const { storeId, store } = await resolveStoreScope(session, sp.store);
  const scopeLabel = store ? store.name : "全店舗";

  // スタッフ・マネージャーは、自店舗のパスワードを入力するまで中身を見せない
  const unlocked = session.role === "ACCOUNTANT" || canEdit || session.payrollUnlockedStoreId === storeId;
  if (!unlocked) {
    return (
      <>
        <Topbar title={session.role === "ACCOUNTANT" ? "スタッフ給与（閲覧専用）" : "設定・給料"} scopeLabel={scopeLabel} roleLabel={ROLE_LABEL[session.role!]} />
        <div className="view">
          {session.role !== "ACCOUNTANT" && <SettingsTabs isOwner={session.role === "OWNER"} />}
          <PayrollPasswordGate storeId={storeId!} />
        </div>
      </>
    );
  }

  const now = new Date();
  const nowJst = jstParts(now);
  const monthOptions: { value: string; label: string }[] = [];
  {
    let y = nowJst.year;
    let m = nowJst.month;
    for (let i = 0; i < 24; i++) {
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

  const staffList = await prisma.staff.findMany({
    where: { storeId: storeId ?? undefined, role: { not: "OWNER" }, store: { kind: { not: "VINTAGE" } } },
    include: { store: true },
    orderBy: [{ active: "desc" }, { role: "asc" }, { hireDate: "asc" }],
  });
  const staffIds = staffList.map((s) => s.id);

  const salaries = await prisma.salary.findMany({ where: { staffId: { in: staffIds }, yearMonth: selectedMonthValue } });
  const salaryByStaff = new Map(salaries.map((s) => [s.staffId, s]));

  // 給料が未保存で給料設定があるスタッフは、オーナーにだけ「仮登録」の額を表示する（保存して確定）
  const [selYear, selMonth] = selectedMonthValue.split("-").map(Number);
  const settings = canEdit ? await loadSalarySettings(staffList.filter((s) => !salaryByStaff.has(s.id))) : new Map<string, EffectiveSalarySetting>();
  const draftSettings = new Map([...settings].filter(([, v]) => hasSalarySetting(v)));
  const salesStoreIds = [
    ...new Set(staffList.filter((s) => s.storeId && (draftSettings.get(s.id)?.serviceTiers.length || draftSettings.get(s.id)?.productRate)).map((s) => s.storeId!)),
  ];
  const storeSales = new Map<string, { service: number; product: number }>();
  if (salesStoreIds.length) {
    const monthVisits = await prisma.visit.findMany({
      where: { storeId: { in: salesStoreIds }, date: { gte: jstDate(selYear, selMonth - 1, 1), lt: jstDate(selYear, selMonth, 1) } },
      select: { storeId: true, amount: true, pointAmount: true, productAmount: true },
    });
    for (const v of monthVisits) {
      const cur = storeSales.get(v.storeId) ?? { service: 0, product: 0 };
      cur.service += visitServiceTotal(v);
      cur.product += v.productAmount ?? 0;
      storeSales.set(v.storeId, cur);
    }
  }

  const rows = staffList.map((s) => {
    const saved = salaryByStaff.get(s.id);
    const setting = draftSettings.get(s.id);
    if (saved || !setting) {
      return {
        staff: s,
        draftNote: null as string | null,
        values: saved ?? { baseSalary: 0, serviceCommission: 0, productCommission: 0, specialAllowance: 0, employmentInsurance: 0, incomeTax: 0, residentTax: 0, memo: null as string | null },
      };
    }
    const draft = draftSalary(setting, storeSales.get(s.storeId ?? "") ?? { service: 0, product: 0 }, {
      insuranceRate: s.store?.insuranceRate ?? 0,
      storeName: s.store?.name ?? "店舗",
      yearMonth: selectedMonthValue,
    });
    return { staff: s, draftNote: draft.note, values: draft.values };
  });

  const totals = rows.reduce(
    (acc, r) => {
      acc.gross += salaryGross(r.values);
      acc.deduction += salaryDeduction(r.values);
      acc.net += salaryNet(r.values);
      return acc;
    },
    { gross: 0, deduction: 0, net: 0 }
  );

  return (
    <>
      <Topbar title={session.role === "ACCOUNTANT" ? "スタッフ給与（閲覧専用）" : "設定・給料"} scopeLabel={scopeLabel} roleLabel={ROLE_LABEL[session.role!]} />
      <div className="view">
        {session.role !== "ACCOUNTANT" && <SettingsTabs isOwner={session.role === "OWNER"} />}

        {canEdit && (
          <div className="card-sub" style={{ margin: "0 0 12px" }}>
            基本給・歩合の率・住民税・給料閲覧用パスワード・雇用保険料率は「<Link href="/payroll/settings">給料設定</Link>」で変更できます。
          </div>
        )}

        <div className="filters" style={{ marginBottom: 16 }}>
          <MonthSelect options={monthOptions} current={selectedMonthValue} />
          <span style={{ fontWeight: 700, color: "var(--accent)" }}>
            {paymentDateLabel(selectedMonthValue)}支払い予定
            <span className="card-sub" style={{ margin: 0, marginLeft: 6, display: "inline", fontWeight: 400 }}>＊翌月10日支払い</span>
          </span>
          <div style={{ flex: 1 }} />
          <span className="card-sub" style={{ margin: 0 }}>
            支給合計 <strong style={{ color: "var(--text)" }}>{yen(totals.gross)}</strong>・控除合計{" "}
            <strong style={{ color: "var(--text)" }}>{yen(totals.deduction)}</strong>・差引合計{" "}
            <strong style={{ color: "var(--text)" }}>{yen(totals.net)}</strong>
          </span>
        </div>

        <div className="card" style={{ marginTop: 0, padding: "4px 20px" }}>
          {rows.map(({ staff: s, values, draftNote }) => (
            <SalaryRow
              draftNote={draftNote}
              key={s.id}
              staffId={s.id}
              staffName={s.name}
              storeName={s.store?.name ?? ""}
              yearMonth={selectedMonthValue}
              baseSalary={values.baseSalary}
              serviceCommission={values.serviceCommission}
              productCommission={values.productCommission}
              specialAllowance={values.specialAllowance}
              employmentInsurance={values.employmentInsurance}
              incomeTax={values.incomeTax}
              residentTax={values.residentTax}
              memo={values.memo ?? ""}
              insuranceRate={s.store?.insuranceRate ?? 0}
              canEdit={canEdit}
            />
          ))}
          {staffList.length === 0 && (
            <div className="card-sub" style={{ padding: "16px 0" }}>
              この店舗にはまだスタッフが登録されていません。
            </div>
          )}
        </div>

        <div className="card-sub" style={{ marginTop: 10 }}>
          {canEdit
            ? "※雇用保険は支給合計×料率、所得税は国税庁の源泉徴収税額表（甲欄・0人）から自動計算します（保存前なら編集可）。住民税は自治体の通知額を手入力してください。登録・編集できるのはオーナーのみです。"
            : "※スタッフの給与です（閲覧のみ）。"}
        </div>
      </div>
    </>
  );
}
