// 売上登録・編集で、技術売上（ポイント以外の金額＋ポイント）の入力を判定する。
// ポイントも技術売上の一種なので、全額ポイント払い（ポイント以外の金額が0円）も技術売上として保存できる。
// 家族割などの0円施術は、金額に「0」が入っていれば保存できる。空欄（undefined）は入れ忘れとして止める。
export type TechnicalSaleCheck =
  | { ok: true; hasTechnical: boolean; amount: number }
  | { ok: false; error: "missingMenu" | "missingAmount" | "invalidAmount" };

export function checkTechnicalSale(input: { menuName: string; amount: number | undefined; pointAmount?: number }): TechnicalSaleCheck {
  const point = input.pointAmount ?? 0;
  const amount = input.amount ?? 0;
  const hasTechnical = input.menuName.length > 0 || amount > 0 || point > 0;
  if (!hasTechnical) return { ok: true, hasTechnical, amount: 0 };
  if (!input.menuName) return { ok: false, error: "missingMenu" };
  if (input.amount === undefined && point === 0) return { ok: false, error: "missingAmount" };
  if (!Number.isInteger(amount) || amount < 0) return { ok: false, error: "invalidAmount" };
  return { ok: true, hasTechnical, amount };
}

export function technicalSaleErrorMessage(error: "missingMenu" | "missingAmount" | "invalidAmount", missingMenuMessage: string): string {
  if (error === "missingMenu") return missingMenuMessage;
  if (error === "missingAmount") return "技術売上の金額を入力してください。家族割などで0円の場合は「0」と入力してください。";
  return "技術売上またはポイントの金額をご確認ください。";
}
