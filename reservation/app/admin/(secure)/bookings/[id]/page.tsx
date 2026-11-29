import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getSlot, SLOT_STATUS_LABEL } from "@/lib/reservations";
import { cancelledMessage, changedMessage, confirmedMessage } from "@/lib/replies";
import { formatJstRange, toJstParts } from "@/lib/time";
import { rescheduleAction, salonboardRegisteredAction, setSlotStatusAction } from "../../../actions";
import { Flash } from "../../../Flash";
import { CopyBox, SubmitButton } from "../../../ui";

export default async function BookingDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdmin();
  const { id } = await params;
  const sp = await searchParams;
  const s = await getSlot(await getDb(), id);
  if (!s || s.kind !== "booking") notFound();
  const start = toJstParts(s.starts_at);
  const minutes = Math.round((s.ends_at.getTime() - s.starts_at.getTime()) / 60000);
  const name = s.customer_name ?? "";
  const menuName = s.menu_name ?? "";

  return (
    <>
      <p className="small">
        <Link href={`/admin/calendar?view=day&date=${start.date}`}>← この日のカレンダー</Link>
        {s.request_id && <> ／ <Link href={`/admin/requests/${s.request_id}`}>元のリクエスト</Link></>}
      </p>
      <h1>
        {name} 様の予約 <span className={`badge badge-${s.status}`}>{SLOT_STATUS_LABEL[s.status]}</span>
      </h1>
      <Flash sp={sp} />

      <div className="grid-2">
        <section className="card">
          <h2>予約内容</h2>
          <table className="simple">
            <tbody>
              <tr><th>日時</th><td>{formatJstRange(s.starts_at, s.ends_at)}（{minutes}分）</td></tr>
              <tr><th>メニュー</th><td>{menuName || "—"}</td></tr>
              <tr><th>お名前</th><td>{name}</td></tr>
              <tr><th>電話番号</th><td>{s.phone ?? "—"}</td></tr>
              <tr><th>メモ</th><td style={{ whiteSpace: "pre-wrap" }}>{s.note ?? "—"}</td></tr>
              <tr><th>担当</th><td>オーナー</td></tr>
            </tbody>
          </table>

          <h2 style={{ marginTop: 16 }}>サロンボード（手作業）</h2>
          <p className="small">
            空き確認：{s.salonboard_checked ? "確認済み" : "未確認"} ／ サロンボードへの登録：
            <b>{s.salonboard_registered ? "登録済み" : "未登録"}</b>
          </p>
          {s.status === "confirmed" && (
            <form action={salonboardRegisteredAction}>
              <input type="hidden" name="slotId" value={s.id} />
              <input type="hidden" name="value" value={s.salonboard_registered ? "false" : "true"} />
              <SubmitButton className="btn btn-small btn-ghost">
                {s.salonboard_registered ? "「未登録」に戻す" : "サロンボードに登録した"}
              </SubmitButton>
            </form>
          )}
          <p className="small muted">
            ※サロンボードとの自動連携はありません。ホットペッパー側からの予約との重なりを防ぐため、サロンボードにも同じ時間を登録してください。
          </p>

          <h2 style={{ marginTop: 16 }}>売上管理アプリとの連携（未接続）</h2>
          <div className="row">
            <button className="btn btn-small btn-ghost" disabled title="将来対応">カルテを開く</button>
            <button className="btn btn-small btn-ghost" disabled title="将来対応">売上登録へ進む</button>
          </div>
          <p className="small muted">将来、顧客の対応付け（手動確認）をしたうえで連携する予定です。</p>
        </section>

        <section className="card">
          <h2>操作</h2>
          {s.status === "confirmed" ? (
            <>
              <div className="row">
                <form action={setSlotStatusAction}>
                  <input type="hidden" name="slotId" value={s.id} />
                  <input type="hidden" name="status" value="visited" />
                  <SubmitButton className="btn btn-small">来店済みにする</SubmitButton>
                </form>
                <form action={setSlotStatusAction}>
                  <input type="hidden" name="slotId" value={s.id} />
                  <input type="hidden" name="status" value="cancelled" />
                  <SubmitButton className="btn btn-small btn-danger" confirmText="この予約をキャンセルしますか？（元に戻せません）">
                    予約をキャンセル
                  </SubmitButton>
                </form>
              </div>

              <h2 style={{ marginTop: 18 }}>日時を変更</h2>
              <form action={rescheduleAction}>
                <input type="hidden" name="slotId" value={s.id} />
                <div className="form-grid">
                  <div>
                    <label>日付</label>
                    <input type="date" name="date" defaultValue={start.date} required />
                  </div>
                  <div>
                    <label>開始時刻</label>
                    <input type="time" name="time" step={300} defaultValue={start.time} required />
                  </div>
                  <div>
                    <label>所要時間（分）</label>
                    <input type="number" name="durationMinutes" min={5} max={600} step={5} defaultValue={minutes} required />
                  </div>
                </div>
                <div style={{ margin: "10px 0" }}>
                  <label className="check-line">
                    <input type="checkbox" name="salonboardChecked" required />
                    <span>サロンボードでも、変更後の時間が空いていることを確認しました</span>
                  </label>
                </div>
                <SubmitButton className="btn btn-small">変更する</SubmitButton>
              </form>
            </>
          ) : (
            <p className="muted">「{SLOT_STATUS_LABEL[s.status]}」の予約は変更できません。</p>
          )}
        </section>
      </div>

      <section className="card">
        <h2>LINE返信文（コピーして公式LINEから送信）</h2>
        <p className="small muted">LINE公式APIには未接続のため、自動送信はしません。サロンボードへの登録を確認してから送ってください。</p>
        {s.status !== "cancelled" && <CopyBox title="予約確定のお知らせ" text={confirmedMessage({ name, start: s.starts_at, end: s.ends_at, menuName })} />}
        {s.status !== "cancelled" && <CopyBox title="日時変更のお知らせ" text={changedMessage({ name, start: s.starts_at, end: s.ends_at, menuName })} />}
        <CopyBox title="キャンセルのお知らせ" text={cancelledMessage({ name, start: s.starts_at })} />
      </section>
    </>
  );
}
