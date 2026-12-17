// 集計・分析のカテゴリ別売上構成比に使う分類。店舗の業態ごとに選択肢が異なる（店販は別項目で金額を集計するためここには含めない）。
export const SALON_CATEGORIES = ["カット", "カラー", "パーマ", "縮毛矯正", "トリートメント", "その他"];
export const LASH_CATEGORIES = [
  "エクステ",
  "つけ放題",
  "リペア",
  "LEDエクステ",
  "LEDつけ放題",
  "LEDリペア",
  "下まつ毛エクステ",
  "まつ毛パーマ",
  "下まつ毛パーマ",
  "カラー",
  "トリートメント",
];

// 古着部門（古着倉庫KUJEKUJE）の分類・ブランド
export const VINTAGE_CATEGORIES = ["トップス", "ボトムス", "アウター", "ワンピース", "雑貨"];
export const VINTAGE_BRANDS = ["ノースフェイス", "アディダス", "ナイキ", "コロンビア"];

export function categoriesForStoreKind(kind: string): string[] {
  if (kind === "LASH") return LASH_CATEGORIES;
  if (kind === "VINTAGE") return VINTAGE_CATEGORIES;
  return SALON_CATEGORIES;
}

// 来店1件につける分類は2つまで。Visit.category に「縮毛矯正／カラー」の形で保存する（1つだけなら従来どおり「カラー」）。
export const MAX_VISIT_CATEGORIES = 2;
export const CATEGORY_SEPARATOR = "／";

// 以前の分類名 → 今の分類名。保存済みのデータは書き換えず、読むときにそろえる
export const LEGACY_CATEGORY_NAMES: Record<string, string> = { ヘアカラー: "カラー" };

export function parseVisitCategories(value: string | null | undefined): string[] {
  const list = (value ?? "").split(CATEGORY_SEPARATOR).map((c) => c.trim()).filter(Boolean).map((c) => LEGACY_CATEGORY_NAMES[c] ?? c);
  return [...new Set(list)].slice(0, MAX_VISIT_CATEGORIES);
}

export function joinVisitCategories(categories: string[]): string {
  return parseVisitCategories(categories.join(CATEGORY_SEPARATOR)).join(CATEGORY_SEPARATOR);
}

// ボタンを押したときの選択。選択中なら外し、2つ選んでいるときの3つ目は追加しない
export function toggleVisitCategory(selected: string[], category: string): string[] {
  if (selected.includes(category)) return selected.filter((c) => c !== category);
  return selected.length >= MAX_VISIT_CATEGORIES ? selected : [...selected, category];
}

type CategorizedVisit = { category: string | null; menuName: string; amount: number; pointAmount?: number | null; productAmount?: number | null };

// 店販だけの来店（施術なし）。分類は選ばなくても「店販」として扱う
export function isProductOnlyVisit(v: Omit<CategorizedVisit, "category">): boolean {
  return !v.menuName && v.amount + (v.pointAmount ?? 0) === 0 && (v.productAmount ?? 0) > 0;
}

// 技術売上（ポイント込み）を分類ごとに合計する。分類が2つなら半分ずつ（端数は1つ目）にし、合計は技術売上と必ず一致する。
// 店販だけの来店は技術売上がないため「未分類」に数えない（店販の金額は別項目で集計する）。
export function serviceTotalsByCategory(visits: CategorizedVisit[]): Map<string, number> {
  const totals = new Map<string, number>();
  const add = (key: string, value: number) => totals.set(key, (totals.get(key) ?? 0) + value);
  for (const v of visits) {
    if (isProductOnlyVisit(v)) continue;
    const service = v.amount + (v.pointAmount ?? 0);
    const [first = "未分類", second] = parseVisitCategories(v.category);
    const half = second ? Math.floor(service / 2) : 0;
    add(first, service - half);
    if (second) add(second, half);
  }
  return totals;
}

// 一覧に出す分類名。店販があれば、選ばなくても自動で「店販」を付ける
export function visitCategoryLabel(v: CategorizedVisit): string {
  const categories = parseVisitCategories(v.category);
  if ((v.productAmount ?? 0) > 0) categories.push("店販");
  return categories.join("・");
}
