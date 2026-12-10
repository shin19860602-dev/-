"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveYearEndAdjustment } from "./actions";
import { yen } from "@/lib/analytics";
import { calcYearEnd, parseYearEndForm, type YearEndInput, type YearEndResult, type YearEndTotals } from "@/lib/yearEndAdjustment";

type Props = {
  staffId: string;
  staffName: string;
  storeName: string;
  year: number;
  saved: boolean;
  totals: YearEndTotals;
  input: YearEndInput;
  result: YearEndResult;
};

type NumberKey = Exclude<keyof YearEndInput, "memo">;

const SECTIONS: { title: string; fields: { key: NumberKey; label: string; unit?: "人" }[] }[] = [
  {
    title: "前の勤め先（今年の途中で入社した人だけ。前職の源泉徴収票から）",
    fields: [
      { key: "prevPay", label: "支払金額" },
      { key: "prevSocialInsurance", label: "社会保険料等の金額" },
      { key: "prevIncomeTax", label: "源泉徴収税額" },
    ],
  },
  {
    title: "保険料（保険料控除申告書から）",
    fields: [
      { key: "otherSocialInsurance", label: "給料天引き以外の社会保険料（国民年金・国保など）" },
      { key: "smallBusinessMutualAid", label: "小規模企業共済等掛金（iDeCoなど）" },
      { key: "lifeInsurance", label: "生命保険料控除額（最大12万円）" },
      { key: "earthquakeInsurance", label: "地震保険料控除額（最大5万円）" },
    ],
  },
  {
    title: "家族（扶養控除等申告書・配偶者控除等申告書から）",
    fields: [
      { key: "spouse", label: "配偶者控除・配偶者特別控除の額" },
      { key: "dependentsGeneral", label: "一般の扶養（16〜18歳・23〜69歳）38万円", unit: "人" },
      { key: "dependentsSpecific", label: "特定扶養（19〜22歳）63万円", unit: "人" },
      { key: "dependentsElderly", label: "老人扶養（70歳以上）48万円", unit: "人" },
      { key: "dependentsElderlyLiving", label: "同居老親等（70歳以上の同居の親）58万円", unit: "人" },
      { key: "specificRelative", label: "特定親族特別控除の額（19〜22歳で収入が多めの家族）" },
      { key: "disabilityEtc", label: "障害者・寡婦・ひとり親・勤労学生の控除の合計" },
    ],
  },
  {
    title: "税額から引くもの",
    fields: [{ key: "housingLoanCredit", label: "住宅借入金等特別控除の額（住宅ローン控除）" }],
  },
];

function ResultTable({ totals, result }: { totals: YearEndTotals; result: YearEndResult }) {
  const rows: [string, number][] = [
    ["支払金額（1年分の支給合計・前職含む）", result.totalPay],
    ["給与所得控除後の金額", result.employmentIncome],
    ["社会保険料等（雇用保険など）", result.socialInsurance],
    ["小規模企業共済等掛金", result.smallBusinessMutualAid],
    ["生命保険料控除", result.lifeInsurance],
    ["地震保険料控除", result.earthquakeInsurance],
    ["配偶者（特別）控除", result.spouse],
    ["扶養控除", result.dependents],
    ["特定親族特別控除", result.specificRelative],
    ["障害者等の控除", result.disabilityEtc],
    ["基礎控除", result.basic],
    ["所得控除の合計", result.totalDeductions],
    ["課税所得（1,000円未満切り捨て）", result.taxableIncome],
    ["算出所得税額", result.computedTax],
    ["住宅ローン控除", result.housingLoanCredit],
    ["年税額（復興特別所得税込み・100円未満切り捨て）", result.annualTax],
    ["源泉徴収した所得税（前職含む）", result.withheld],
  ];
  const refund = result.difference > 0;
  return (
    <div>
      <div className="meta" style={{ marginBottom: 6 }}>
        給料の保存がある月：{totals.months}か月分 ／ 支給 {yen(totals.pay)}・雇用保険 {yen(totals.employmentInsurance)}・所得税 {yen(totals.incomeTax)}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "2px 12px", fontSize: 12.5 }}>
        {rows
          .filter(([, v], i) => v !== 0 || i < 2 || i >= 10)
          .map(([label, v]) => (
            <div key={label} style={{ display: "contents" }}>
              <div className="meta">{label}</div>
              <div style={{ textAlign: "right" }}>{yen(v)}</div>
            </div>
          ))}
      </div>
      <div
        style={{
          marginTop: 10,
          padding: "8px 12px",
          borderRadius: 8,
          background: "var(--surface-2, rgba(0,0,0,0.04))",
          fontWeight: 700,
          display: "flex",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <span>{result.difference === 0 ? "過不足なし" : refund ? "還付（本人に返す）" : "徴収（追加で引く）"}</span>
        <span style={{ color: refund ? "var(--accent)" : undefined }}>{yen(Math.abs(result.difference))}</span>
      </div>
    </div>
  );
}

export default function YearEndForm(props: Props) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [values, setValues] = useState<Record<string, string>>({});

  function startEdit() {
    const v: Record<string, string> = { memo: props.input.memo };
    for (const s of SECTIONS) for (const f of s.fields) v[f.key] = props.input[f.key] ? String(props.input[f.key]) : "";
    setValues(v);
    setError(null);
    setEditing(true);
  }

  const preview = editing ? parseYearEndForm((k) => values[k] ?? "") : null;
  const liveResult = preview?.ok ? calcYearEnd(props.totals, preview.values) : props.result;

  const title = (
    <div className="title" style={{ marginBottom: 6 }}>
      {props.staffName}
      <span className="card-sub" style={{ margin: 0, marginLeft: 8, display: "inline" }}>{props.storeName}</span>
      <span className="badge" style={{ marginLeft: 8 }}>{props.saved ? "控除入力済み" : "控除未入力"}</span>
    </div>
  );

  if (!editing) {
    return (
      <div className="list-row" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div className="grow" style={{ minWidth: 260 }}>
          {title}
          <ResultTable totals={props.totals} result={props.result} />
          {props.input.memo && <div className="meta" style={{ marginTop: 6 }}>メモ：{props.input.memo}</div>}
        </div>
        <button type="button" className="btn-ghost" style={{ padding: "5px 12px", fontSize: 11.5 }} onClick={startEdit}>
          控除を入力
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
          const result = await saveYearEndAdjustment(formData);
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
      <input type="hidden" name="year" value={props.year} />
      {title}
      <div className="meta" style={{ marginBottom: 10 }}>空欄は0円（0人）として計算します。入力すると下の計算結果がすぐ変わります。</div>
      {SECTIONS.map((section) => (
        <div key={section.title} style={{ marginBottom: 12 }}>
          <div className="form-label" style={{ fontWeight: 700, marginBottom: 6 }}>{section.title}</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
            {section.fields.map((f) => (
              <div key={f.key}>
                <label className="form-label">
                  {f.label}（{f.unit ?? "円"}）
                </label>
                <input
                  className="field-input"
                  name={f.key}
                  type="text"
                  inputMode="numeric"
                  value={values[f.key] ?? ""}
                  onChange={(e) => setValues((cur) => ({ ...cur, [f.key]: e.target.value }))}
                />
              </div>
            ))}
          </div>
        </div>
      ))}
      <div style={{ marginBottom: 12 }}>
        <label className="form-label">メモ（任意）</label>
        <input className="field-input" name="memo" type="text" value={values.memo ?? ""} onChange={(e) => setValues((cur) => ({ ...cur, memo: e.target.value }))} placeholder="申告書の受け取り日など" />
      </div>

      <div style={{ marginBottom: 12 }}>
        <div className="form-label" style={{ fontWeight: 700, marginBottom: 6 }}>計算結果（保存前の見込み）</div>
        {preview && !preview.ok ? <div className="auth-error">{preview.error}</div> : <ResultTable totals={props.totals} result={liveResult} />}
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
