import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { findConflicts, getRequest, REQUEST_STATUS_LABEL, requestWishes } from "@/lib/reservations";
import { receivedMessage, unavailableMessage } from "@/lib/replies";
import { addMinutes, formatJst, formatJstRange, toJstParts } from "@/lib/time";
import { confirmRequestAction, setRequestStatusAction } from "../../../actions";
import { Flash } from "../../../Flash";
import { CopyBox, SubmitButton } from "../../../ui";

function SalonboardCheck() {
  return (
    <label className="check-line">
      <input type="checkbox" name="salonboardChecked" required />
      <span>サロンボードでも、この時間が空いていることを確認しました</span>
    </label>
  );
}

export default async function RequestDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdmin();
  const { id } = await params;
  const sp = await searchParams;
  const db = await getDb();
  const r = await getRequest(db, id);
  if (!r) notFound();

  const open = r.status === "received" || r.status === "reviewing";
  const knownDuration = r.menu_duration_minutes;
  const checkDuration = knownDuration ?? 30;
  const wishes = await Promise.all(
    requestWishes(r).map(async (w) => ({ at: w, conflicts: await findConflicts(db, w, addMinutes(w, checkDuration)) })),
  );

  return (
    <>
      <p className="small"><Link href="/admin/requests">← リクエスト一覧</Link></p>
      <h1>
        {r.customer_name} 様のリクエスト <span className={`badge badge-${r.status}`}>{REQUEST_STATUS_LABEL[r.status]}</span>
      </h1>
      <Flash sp={sp} />

      <div className="grid-2">
        <section className="card">
          <h2>リクエスト内容</h2>
          <table className="simple">
            <tbody>
              <tr><th>受付番号</th><td>{r.public_code}</td></tr>
              <tr><th>受付日時</th><td>{formatJst(r.created_at)}</td></tr>
              <tr><th>メニュー</th><td>{r.menu_name}<br /><span className="small muted">
                {r.menu_price_yen != null ? `¥${r.menu_price_yen.toLocaleString()}` : "料金未設定"} ／ {knownDuration != null ? `${knownDuration}分` : "所要時間未設定"}
              </span></td></tr>
              <tr><th>お名前</th><td>{r.customer_name}{r.customer_kana && `（${r.customer_kana}）`}</td></tr>
              <tr><th>電話番号</th><td>{r.phone}</td></tr>
              <tr><th>LINE表示名</th><td>{r.line_name ?? "—"}</td></tr>
              <tr><th>来店</th><td>{r.visit_type === "first" ? "はじめて" : "2回目以降"}</td></tr>
              <tr><th>ご相談</th><td style={{ whiteSpace: "pre-wrap" }}>{r.message ?? "—"}</td></tr>
            </tbody>
          </table>
          <p className="small muted">
            既存顧客との対応付け：未実施（氏名だけで自動統合はしません。将来、売上管理アプリと連携する際に手動で確認します）
          </p>
          {open && (
            <div className="row" style={{ marginTop: 10 }}>
              {r.status === "received" && (
                <form action={setRequestStatusAction}>
                  <input type="hidden" name="requestId" value={r.id} />
                  <input type="hidden" name="status" value="reviewing" />
                  <SubmitButton className="btn btn-small btn-ghost">確認中にする</SubmitButton>
                </form>
              )}
              <form action={setRequestStatusAction}>
                <input type="hidden" name="requestId" value={r.id} />
                <input type="hidden" name="status" value="cancelled" />
                <SubmitButton className="btn btn-small btn-danger" confirmText="このリクエストをキャンセル（お断り）にしますか？">
                  キャンセル（お断り）にする
                </SubmitButton>
              </form>
            </div>
          )}
          {r.booking_id && (
            <p style={{ marginTop: 12 }}>
              <Link className="btn btn-small" href={`/admin/bookings/${r.booking_id}`}>確定した予約を見る →</Link>
            </p>
          )}
        </section>

        <section className="card">
          <h2>日時を決めて確定する</h2>
          {!open ? (
            <p className="muted">このリクエストは「{REQUEST_STATUS_LABEL[r.status]}」のため、確定操作はできません。</p>
          ) : (
            <>
              <div className="notice notice-sun small">
                手順：①サロンボードで空きを確認 → ②ここで確定 → ③サロンボードにも予約を登録 → ④お客様へLINEで連絡。
                <br />「空き／重複」はこのシステム内の予約だけで判定しています（{knownDuration ?? "30（仮）"}分で判定）。
              </div>
              {wishes.map((w, i) => {
                const free = w.conflicts.length === 0;
                return (
                  <form key={i} action={confirmRequestAction} className={`wish-option ${free ? "free" : "busy"}`}>
                    <input type="hidden" name="requestId" value={r.id} />
                    <input type="hidden" name="startsAt" value={w.at.toISOString()} />
                    <div className="row">
                      <b>第{i + 1}希望</b>
                      <span>{formatJst(w.at)}〜</span>
                      {free ? <span className="badge badge-free">空き</span> : <span className="badge badge-busy">重複あり</span>}
                    </div>
                    {!free && (
                      <p className="small" style={{ margin: "4px 0" }}>
                        重なる枠：{w.conflicts.map((c) => `${formatJstRange(c.starts_at, c.ends_at)}（${c.kind === "block" ? c.block_reason ?? "受付停止" : "予約"}）`).join("、")}
                      </p>
                    )}
                    <div className="form-grid">
                      <div>
                        <label>所要時間（分）</label>
                        <input type="number" name="durationMinutes" min={5} max={600} step={5} defaultValue={knownDuration ?? ""} required placeholder="例: 30" />
                      </div>
                    </div>
                    <div style={{ margin: "10px 0" }}><SalonboardCheck /></div>
                    <SubmitButton className="btn btn-small">第{i + 1}希望で確定する</SubmitButton>
                  </form>
                );
              })}
              <details className="wish-option">
                <summary><b>別の日時で確定する</b>（お客様と相談して決めた場合）</summary>
                <form action={confirmRequestAction}>
                  <input type="hidden" name="requestId" value={r.id} />
                  <div className="form-grid">
                    <div>
                      <label>日付</label>
                      <input type="date" name="date" required defaultValue={toJstParts(r.wish1_at).date} />
                    </div>
                    <div>
                      <label>開始時刻</label>
                      <input type="time" name="time" step={300} required />
                    </div>
                    <div>
                      <label>所要時間（分）</label>
                      <input type="number" name="durationMinutes" min={5} max={600} step={5} defaultValue={knownDuration ?? ""} required />
                    </div>
                  </div>
                  <div style={{ margin: "10px 0" }}><SalonboardCheck /></div>
                  <SubmitButton className="btn btn-small">この日時で確定する</SubmitButton>
                </form>
              </details>
            </>
          )}
        </section>
      </div>

      <section className="card">
        <h2>LINE返信文（コピーして公式LINEから送信）</h2>
        <p className="small muted">LINE公式APIには未接続のため、自動送信はしません。</p>
        <CopyBox title="受付のお知らせ（まだ確定していないことを伝える）" text={receivedMessage({ name: r.customer_name, code: r.public_code, wishes: requestWishes(r), menuName: r.menu_name })} />
        <CopyBox title="ご希望の日時が埋まっていた場合" text={unavailableMessage({ name: r.customer_name })} />
        <p className="small muted">確定のお知らせ文は、確定後の予約詳細画面に表示されます。</p>
      </section>
    </>
  );
}
