"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveSalarySetting } from "./actions";
import { yen } from "@/lib/analytics";
import { sanitizeAmountInput } from "@/lib/format";
import { residentTaxMonths, type CommissionTier } from "@/lib/payrollRules";

type Props = {
  staffId: string;
  staffName: string;
  storeName: string;
  source: "saved" | "default" | "none";
  baseSalary: number;
  serviceTiers: CommissionTier[];
  productRate: number;
  residentTax: number;
  residentTaxSchedule: Record<string, number>;
  currentFiscalYear: number; // 今の住民税の年度（6月始まりの年）
};

const monthLabel = (yearMonth: string) => `${Number(yearMonth.slice(5))}月`;

const SOURCE_LABEL = { saved: "設定済み", default: "初期値（未保存）", none: "未設定" } as const;

function tierLabel(tiers: CommissionTier[], index: number) {
  const next = tiers[index + 1];
  return next ? `${yen(tiers[index].min)}〜${yen(next.min - 1)}` : `${yen(tiers[index].min)}以上`;
}

export default function SalarySettingForm(props: Props) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [tiers, setTiers] = useState<{ min: string; rate: string }[]>([]);
  const [taxYear, setTaxYear] = useState(props.currentFiscalYear);
  const [taxMonths, setTaxMonths] = useState<string[]>([]);

  const scheduleFor = (year: number) => residentTaxMonths(year).map((ym) => (props.residentTaxSchedule[ym] !== undefined ? String(props.residentTaxSchedule[ym]) : ""));

  function startEdit() {
    setTiers(props.serviceTiers.length ? props.serviceTiers.map((t) => ({ min: String(t.min), rate: String(t.rate) })) : [{ min: "", rate: "" }]);
    setTaxYear(props.currentFiscalYear);
    setTaxMonths(scheduleFor(props.currentFiscalYear));
    setError(null);
    setEditing(true);
  }

  const viewMonths = residentTaxMonths(props.currentFiscalYear);
  const hasViewSchedule = viewMonths.some((ym) => props.residentTaxSchedule[ym] !== undefined);

  const title = (
    <div className="title" style={{ marginBottom: 6 }}>
      {props.staffName}
      <span className="card-sub" style={{ margin: 0, marginLeft: 8, display: "inline" }}>{props.storeName}</span>
      <span className="badge" style={{ marginLeft: 8 }}>{SOURCE_LABEL[props.source]}</span>
    </div>
  );

  if (!editing) {
    return (
      <div className="list-row" style={{ alignItems: "flex-start" }}>
        <div className="grow" style={{ minWidth: 0 }}>
          {title}
          <div className="meta">基本給　{yen(props.baseSalary)}</div>
          <div className="meta">
            技術歩合（店舗の技術売上・ポイント込み）
            {props.serviceTiers.length ? "" : "なし"}
          </div>
          {props.serviceTiers.length > 0 && (
            <div className="meta" style={{ paddingLeft: 12 }}>
              {props.serviceTiers.map((t, i) => (
                <div key={t.min}>
                  {tierLabel(props.serviceTiers, i)}：{t.rate}%
                </div>
              ))}
              <div>（{yen(props.serviceTiers[0].min)}未満は0%。売上全体にその段階の率をかける）</div>
            </div>
          )}
          <div className="meta">商品歩合（店舗の店販売上・税抜）　{props.productRate > 0 ? `${props.productRate}%` : "なし"}</div>
          <div className="meta">
            住民税（{props.currentFiscalYear}年6月〜{props.currentFiscalYear + 1}年5月）　{hasViewSchedule ? "" : `毎月 ${yen(props.residentTax)}`}
          </div>
          {hasViewSchedule && (
            <div className="meta" style={{ paddingLeft: 12, display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))", gap: "0 10px" }}>
              {viewMonths.map((ym) => (
                <div key={ym}>
                  {monthLabel(ym)} {yen(props.residentTaxSchedule[ym] ?? props.residentTax)}
                </div>
              ))}
            </div>
          )}
        </div>
        <button type="button" className="btn-ghost" style={{ padding: "5px 12px", fontSize: 11.5 }} onClick={startEdit}>
          {props.source === "none" ? "設定" : "変更"}
        </button>
      </div>
    );
  }

  return (
    <form
      className="card-pad"
      style={{ borderBottom: "1px solid var(--border)", paddingLeft: 0, paddingRight: 0 }}
      action={(formData) => {
        setError(null);
        startTransition(async () => {
          const result = await saveSalarySetting(formData);
          if (result.ok) {
            setEditing(false);
            router.refresh();
          } else {
            setError(result.error);
          }
        });
      }}
    >
      <input type="hidden" name="staffId" value={props.staffId} />
      {title}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12, marginBottom: 12 }}>
        <div>
          <label className="form-label">基本給（円）</label>
          <input className="field-input" name="baseSalary" type="text" inputMode="numeric" defaultValue={props.baseSalary || ""} onChange={sanitizeAmountInput} />
        </div>
        <div>
          <label className="form-label">商品歩合（%・店販売上の税抜額にかける）</label>
          <input className="field-input" name="productRate" type="text" inputMode="decimal" defaultValue={props.productRate || ""} placeholder="例：10" />
        </div>
        <div>
          <label className="form-label">住民税（円・下の1年分を入れていない月の額）</label>
          <input className="field-input" name="residentTax" type="text" inputMode="numeric" defaultValue={props.residentTax || ""} onChange={sanitizeAmountInput} />
        </div>
      </div>

      <label className="form-label">技術歩合（店舗のその月の技術売上・ポイント込み。売上全体に該当段階の率をかける）</label>
      <div style={{ display: "grid", gap: 6, marginBottom: 8 }}>
        {tiers.map((t, i) => (
          <div key={i} style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <input
              className="field-input"
              name="tierMin"
              type="text"
              inputMode="numeric"
              value={t.min}
              placeholder="売上（例：710000）"
              style={{ width: 150 }}
              onChange={(e) => setTiers((cur) => cur.map((x, j) => (j === i ? { ...x, min: e.target.value.replace(/[^0-9０-９]/g, "") } : x)))}
            />
            <span className="card-sub" style={{ margin: 0 }}>円以上で</span>
            <input
              className="field-input"
              name="tierRate"
              type="text"
              inputMode="decimal"
              value={t.rate}
              placeholder="率"
              style={{ width: 70 }}
              onChange={(e) => setTiers((cur) => cur.map((x, j) => (j === i ? { ...x, rate: e.target.value } : x)))}
            />
            <span className="card-sub" style={{ margin: 0 }}>%</span>
            <button type="button" className="btn-ghost" style={{ padding: "4px 10px", fontSize: 11.5 }} onClick={() => setTiers((cur) => cur.filter((_, j) => j !== i))}>
              削除
            </button>
          </div>
        ))}
        <div>
          <button type="button" className="btn-ghost" style={{ padding: "4px 10px", fontSize: 11.5 }} onClick={() => setTiers((cur) => [...cur, { min: "", rate: "" }])}>
            段階を追加
          </button>
        </div>
      </div>

      <label className="form-label">住民税の1年分（自治体の通知書の月ごとの額。空欄の月は上の額を使います）</label>
      <input type="hidden" name="residentTaxYear" value={taxYear} />
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
        <select
          className="field-input"
          style={{ width: "auto" }}
          value={taxYear}
          onChange={(e) => {
            const year = Number(e.target.value);
            setTaxYear(year);
            setTaxMonths(scheduleFor(year));
          }}
        >
          {[props.currentFiscalYear - 1, props.currentFiscalYear, props.currentFiscalYear + 1].map((y) => (
            <option key={y} value={y}>
              {y}年6月〜{y + 1}年5月
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn-ghost"
          style={{ padding: "4px 10px", fontSize: 11.5 }}
          onClick={() => setTaxMonths((cur) => cur.map((v, i) => (i >= 2 ? cur[1] : v)))}
        >
          7月の額を8月〜翌5月にコピー
        </button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))", gap: 8, marginBottom: 12 }}>
        {residentTaxMonths(taxYear).map((ym, i) => (
          <div key={ym}>
            <label className="form-label">{i === 7 ? `${ym.slice(0, 4)}年` : ""}{monthLabel(ym)}</label>
            <input
              className="field-input"
              name="residentTaxMonth"
              type="text"
              inputMode="numeric"
              value={taxMonths[i] ?? ""}
              onChange={(e) => {
                const value = e.target.value.replace(/[^0-9０-９]/g, "");
                setTaxMonths((cur) => cur.map((v, j) => (j === i ? value : v)));
              }}
            />
          </div>
        ))}
      </div>

      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn-primary" type="submit" disabled={pending} style={{ padding: "6px 14px" }}>
          {pending ? "保存中…" : "保存"}
        </button>
        <button type="button" className="btn-ghost" style={{ padding: "6px 14px" }} disabled={pending} onClick={() => setEditing(false)}>
          キャンセル
        </button>
      </div>
      {error && <div className="auth-error" style={{ marginTop: 8 }}>{error}</div>}
    </form>
  );
}
