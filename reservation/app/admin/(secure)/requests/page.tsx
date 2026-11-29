import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { findConflicts, listRequests, REQUEST_STATUS_LABEL, requestWishes, type RequestStatus } from "@/lib/reservations";
import { getReception } from "@/lib/settings";
import { addMinutes, formatJst } from "@/lib/time";
import { Flash } from "../../Flash";

const TABS: { key: string; label: string; statuses?: RequestStatus[] }[] = [
  { key: "open", label: "未対応（受付済み・確認中）", statuses: ["received", "reviewing"] },
  { key: "confirmed", label: "確定", statuses: ["confirmed"] },
  { key: "cancelled", label: "キャンセル", statuses: ["cancelled"] },
  { key: "all", label: "すべて" },
];

export default async function RequestsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const tab = TABS.find((t) => t.key === sp.tab) ?? TABS[0];
  const db = await getDb();
  const [rows, reception] = await Promise.all([listRequests(db, tab.statuses), getReception(db)]);
  const isOpen = (s: RequestStatus) => s === "received" || s === "reviewing";

  // 未対応のリクエストだけ、希望日時が確定予約・受付停止枠と重なっていないか表示（30分または設定済み所要時間で判定）
  const availability = new Map<string, boolean[]>();
  for (const r of rows) {
    if (!isOpen(r.status)) continue;
    const d = r.menu_duration_minutes ?? 30;
    availability.set(r.id, await Promise.all(requestWishes(r).map(async (w) => (await findConflicts(db, w, addMinutes(w, d))).length === 0)));
  }

  return (
    <>
      <h1>予約リクエスト</h1>
      <Flash sp={sp} />
      {reception && !reception.isConfirmed && (
        <div className="notice notice-sun small">
          受付時間は<b>仮設定</b>です（実際の営業時間として未確認）。<Link href="/admin/settings">設定</Link>で確認してください。
        </div>
      )}
      <div className="notice notice-sea small">
        「空き」は<b>この予約システム内</b>の確定予約・受付停止枠との比較です。ホットペッパー（サロンボード）から入った予約は含まれないため、
        確定前に必ずサロンボードも確認してください。
      </div>
      <nav className="tabs">
        {TABS.map((t) => (
          <Link key={t.key} href={`/admin/requests?tab=${t.key}`} className={t.key === tab.key ? "active" : ""}>
            {t.label}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <p className="muted">該当するリクエストはありません。</p>
      ) : (
        <div className="req-list">
          {rows.map((r) => {
            const av = availability.get(r.id);
            return (
              <Link key={r.id} href={`/admin/requests/${r.id}`} className={`req-card st-${r.status}`}>
                <div className="row">
                  <span className={`badge badge-${r.status}`}>{REQUEST_STATUS_LABEL[r.status]}</span>
                  <b>{r.customer_name} 様</b>
                  <span className="small muted">{r.visit_type === "first" ? "初回" : "再来"}</span>
                  <span className="spacer" />
                  <span className="small muted">受付 {formatJst(r.created_at)} ／ {r.public_code}</span>
                </div>
                <div className="small" style={{ margin: "4px 0" }}>{r.menu_name}</div>
                {requestWishes(r).map((w, i) => (
                  <div key={i} className="wish-line">
                    <span className="muted">第{i + 1}希望</span>
                    <span>{formatJst(w)}</span>
                    {av && (av[i] ? <span className="badge badge-free">空き</span> : <span className="badge badge-busy">重複あり</span>)}
                  </div>
                ))}
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
