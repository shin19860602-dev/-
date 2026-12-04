import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";
import { resolveStoreScope } from "@/lib/scope";
import { prisma } from "@/lib/prisma";
import { loadSalarySettings } from "@/lib/salarySettings";
import { jstParts } from "@/lib/date";
import { residentTaxFiscalYear } from "@/lib/payrollRules";
import Topbar from "../../Topbar";
import SettingsTabs from "../../SettingsTabs";
import PayrollPasswordForm from "../PayrollPasswordForm";
import InsuranceRateForm from "../InsuranceRateForm";
import SalarySettingForm from "./SalarySettingForm";

// 給料設定（オーナー専用）：スタッフごとの基本給・歩合・住民税、給料閲覧用パスワード、雇用保険料率
export default async function PayrollSettingsPage({ searchParams }: { searchParams: Promise<{ store?: string }> }) {
  const session = await requireSession();
  if (!session) redirect("/");
  if (session.role !== "OWNER") redirect("/payroll");

  const sp = await searchParams;
  const { storeId, store } = await resolveStoreScope(session, sp.store);
  const scopeLabel = store ? store.name : "全店舗";

  const [staffList, stores] = await Promise.all([
    prisma.staff.findMany({
      where: { storeId: storeId ?? undefined, role: { not: "OWNER" }, active: true, store: { kind: { not: "VINTAGE" } } },
      include: { store: true },
      orderBy: [{ storeId: "asc" }, { role: "asc" }, { hireDate: "asc" }],
    }),
    prisma.store.findMany({
      where: { kind: { not: "VINTAGE" }, ...(storeId ? { id: storeId } : {}) },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, payrollPassword: true, insuranceRate: true },
    }),
  ]);
  const settings = await loadSalarySettings(staffList);
  const nowJst = jstParts(new Date());
  const currentFiscalYear = residentTaxFiscalYear(`${nowJst.year}-${String(nowJst.month + 1).padStart(2, "0")}`);

  return (
    <>
      <Topbar title="設定・給料設定" scopeLabel={scopeLabel} roleLabel="オーナー全権限" />
      <div className="view">
        <SettingsTabs isOwner />

        <div className="card card-pad" style={{ marginBottom: 16 }}>
          <div className="card-title">スタッフごとの給料設定</div>
          <div className="card-sub">
            住民税は6月〜翌5月の1年分を月ごとに登録できます。ここで決めた基本給・歩合・住民税をもとに、給料画面で未保存の月を「仮登録」として自動計算します。
            保存済みの給料は変わりません。技術歩合・商品歩合は、所属店舗のその月の売上で計算します。
          </div>
          {staffList.map((s) => {
            const setting = settings.get(s.id);
            return (
              <SalarySettingForm
                key={`${s.id}-${setting?.source ?? "none"}-${JSON.stringify(setting ?? {})}`}
                staffId={s.id}
                staffName={s.name}
                storeName={s.store?.name ?? ""}
                source={setting?.source ?? "none"}
                baseSalary={setting?.baseSalary ?? 0}
                serviceTiers={setting?.serviceTiers ?? []}
                productRate={setting?.productRate ?? 0}
                residentTax={setting?.residentTax ?? 0}
                residentTaxSchedule={setting?.residentTaxSchedule ?? {}}
                currentFiscalYear={currentFiscalYear}
              />
            );
          })}
          {staffList.length === 0 && <div className="card-sub" style={{ padding: "16px 0" }}>この店舗にはまだスタッフが登録されていません。</div>}
        </div>

        <div className="grid-2" style={{ marginBottom: 16 }}>
          <div className="card card-pad">
            <div className="card-title">給料閲覧用パスワード</div>
            <div className="card-sub">スタッフ・マネージャーが自店舗の給料を見る際に入力するパスワードです。</div>
            <div>
              {stores.map((s) => (
                <PayrollPasswordForm key={s.id} storeId={s.id} storeName={s.name} isSet={!!s.payrollPassword} />
              ))}
            </div>
          </div>
          <div className="card card-pad">
            <div className="card-title">雇用保険料率</div>
            <div className="card-sub">労働者負担分の料率（%）。年度ごとに改定されるため、毎年確認して更新してください。</div>
            <div>
              {stores.map((s) => (
                <InsuranceRateForm key={s.id} storeId={s.id} storeName={s.name} rate={s.insuranceRate} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
