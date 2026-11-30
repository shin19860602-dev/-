import { requireAdmin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listAudit } from "@/lib/reservations";
import { formatJst } from "@/lib/time";

const ACTION_LABEL: Record<string, string> = {
  "admin.login": "管理者ログイン",
  "request.create": "リクエスト受付",
  "request.confirm": "リクエストを確定",
  "request.status": "リクエストの状態変更",
  "booking.create": "予約を直接登録",
  "booking.reschedule": "予約の日時変更",
  "booking.status": "予約の状態変更",
  "booking.salonboard": "サロンボード登録の記録",
  "block.create": "受付停止枠を登録",
  "block.status": "受付停止枠の解除",
  "settings.reception": "受付時間の変更",
  "menu.create": "メニュー追加",
  "menu.update": "メニュー変更",
  "line.sent": "LINEでお知らせを送信",
  "line.failed": "LINE送信に失敗",
};

export default async function LogsPage() {
  await requireAdmin();
  const logs = await listAudit(await getDb());
  return (
    <>
      <h1>操作履歴</h1>
      <p className="small muted">最新200件。個人情報（氏名・電話番号）は記録していません。</p>
      <div className="table-scroll">
        <table className="simple">
          <thead>
            <tr><th>日時</th><th>操作者</th><th>操作</th><th>対象</th><th>内容</th></tr>
          </thead>
          <tbody>
            {logs.map((l) => (
              <tr key={l.id}>
                <td style={{ whiteSpace: "nowrap" }}>{formatJst(l.at)}</td>
                <td>{l.actor}</td>
                <td>{ACTION_LABEL[l.action] ?? l.action}</td>
                <td className="small">{l.target_type ? `${l.target_type}:${l.target_id?.slice(0, 8)}` : "—"}</td>
                <td className="small" style={{ wordBreak: "break-all" }}>{l.detail ? JSON.stringify(l.detail) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
