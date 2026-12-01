// 売上登録・編集で、技術売上（ポイント以外の金額＋ポイント）の入力を判定する。
// ポイントも技術売上の一種なので、全額ポイント払い（ポイント以外の金額が0円）も技術売上として保存できる。
export type TechnicalSaleCheck =
  | { ok: true; hasTechnical: boolean; amount: number }
  | { ok: false; error: "missingMenu" | "invalidAmount" };

export function checkTechnicalSale(input: { menuName: string; amount: number; pointAmount?: number }): TechnicalSaleCheck {
  const point = input.pointAmount ?? 0;
  const hasTechnical = input.menuName.length > 0 || input.amount > 0 || point > 0;
  if (!hasTechnical) return { ok: true, hasTechnical, amount: 0 };
  if (!input.menuName) return { ok: false, error: "missingMenu" };
  if (!Number.isInteger(input.amount) || input.amount < 0 || input.amount + point <= 0) return { ok: false, error: "invalidAmount" };
  return { ok: true, hasTechnical, amount: input.amount };
}
