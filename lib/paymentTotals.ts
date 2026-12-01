export function paymentTotals(visits: { amount: number; productAmount?: number | null; paymentMethod?: string | null }[]) {
  return visits.reduce((totals, visit) => {
    const amount = visit.amount + (visit.productAmount ?? 0);
    if (visit.paymentMethod === "cash") totals.cash += amount;
    else if (visit.paymentMethod === "credit") totals.credit += amount;
    else totals.unknown += amount;
    return totals;
  }, { cash: 0, credit: 0, unknown: 0 });
}

// 売上の内訳。技術売上＝現金＋クレジット＋ポイント（＋支払方法未登録）、商品売上＝現金＋クレジット（＋未登録）。
// amount はポイント分を除いた登録額なので、ポイントは技術売上の支払方法の一つとして足す（合計に二重加算しない）。
export type SalesBreakdown = {
  service: { cash: number; credit: number; point: number; unknown: number; total: number };
  product: { cash: number; credit: number; unknown: number; total: number };
  total: number;
};
export function salesBreakdown(
  visits: { amount: number; productAmount?: number | null; pointAmount?: number | null; paymentMethod?: string | null }[]
): SalesBreakdown {
  const service = { cash: 0, credit: 0, point: 0, unknown: 0, total: 0 };
  const product = { cash: 0, credit: 0, unknown: 0, total: 0 };
  for (const v of visits) {
    const productAmount = v.productAmount ?? 0;
    const key = v.paymentMethod === "cash" ? "cash" : v.paymentMethod === "credit" ? "credit" : "unknown";
    service[key] += v.amount;
    product[key] += productAmount;
    service.point += v.pointAmount ?? 0;
  }
  service.total = service.cash + service.credit + service.point + service.unknown;
  product.total = product.cash + product.credit + product.unknown;
  return { service, product, total: service.total + product.total };
}
