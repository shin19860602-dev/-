"use client";

import { MAX_VISIT_CATEGORIES, joinVisitCategories, toggleVisitCategory } from "@/lib/categories";

// 分類のボタン（2つまで選べる）。店販は商品を入れると自動で付くため、押すボタンではなく表示だけ
export default function CategoryPicker({
  options,
  selected,
  onChange,
  hasProduct,
}: {
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  hasProduct: boolean;
}) {
  // 以前の分類など、今の選択肢にないものも外せるように表示する
  const all = [...new Set([...options, ...selected])];
  const full = selected.length >= MAX_VISIT_CATEGORIES;
  return (
    <>
      <label className="form-label">分類（任意・{MAX_VISIT_CATEGORIES}つまで選べます・集計に使用）</label>
      <input type="hidden" name="category" value={joinVisitCategories(selected)} />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
        {all.map((c) => {
          const active = selected.includes(c);
          return (
            <button
              key={c}
              type="button"
              className={active ? "btn-primary" : "btn-ghost"}
              style={{ padding: "6px 12px", fontSize: 12, opacity: !active && full ? 0.45 : 1 }}
              aria-pressed={active}
              disabled={!active && full}
              onClick={() => onChange(toggleVisitCategory(selected, c))}
            >
              {c}
            </button>
          );
        })}
        {hasProduct && <span className="badge badge-good">店販（自動）</span>}
      </div>
      {full && <div className="card-sub" style={{ margin: "6px 0 0" }}>変えるときは、選んだ分類をもう一度押して外してください。</div>}
    </>
  );
}
