import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getRequest, getSlot, SLOT_STATUS_LABEL } from "@/lib/reservations";
import { alreadySent, canSend, LINE_KIND_LABEL, lineConfig, listNotices, sendBlockReason, type LineNoticeKind } from "@/lib/line";
import { cancelledMessage, changedMessage, confirmedMessage } from "@/lib/replies";
import { formatJstRange, toJstParts } from "@/lib/time";
import { rescheduleAction, salonboardRegisteredAction, sendLineNoticeAction, setSlotStatusAction } from "../../../actions";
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
  const db = await getDb();
  const s = await getSlot(db, id);
  if (!s || s.kind !== "booking") notFound();
  const req = s.request_id ? await getRequest(db, s.request_id) : null;
  const notices = await listNotices(db, s.id);
  const cfg = lineConfig();
  const lineKinds: LineNoticeKind[] = s.status === "cancelled" ? ["cancelled"] : ["confirmed", "changed"];
  const start = toJstParts(s.starts_at);
  const minutes = Math.round((s.ends_at.getTime() - s.starts_at.getTime()) / 60000);
  const name = s.customer_name ?? "";
  const menuName = s.menu_name ?? "";
  // サロンボードに手入力する時に見やすいメモ（コピーして横に置いて使う）
  const salonboardMemo = [
    "【サロンボード入力用】",
    `日時：${formatJstRange(s.starts_at, s.ends_at)}（${minutes}分）`,
    `お名前：${name}`,
    ...(req?.customer_kana ? [`フリガナ：${req.customer_kana}`] : []),
    `電話番号：${s.phone ?? "—"}`,
    `メニュー：${menuName || "—"}`,
    ...(req ? [`来店：${req.visit_type === "first" ? "はじめて" : "2回目以降"}`, `受付番号：${req.public_code}`] : []),
    ...(s.note ? [`メモ：${s.note}`] : []),
  ].join("\n");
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
          <details style={{ margin: "10px 0" }}>
            <summary className="small"><b>サロンボード入力用メモを表示</b></summary>
            <CopyBox title="サロンボードに入力する内容" text={salonboardMemo} />
          </details>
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
        <h2>LINEでお知らせを送る</h2>
        {!canSend(cfg) ? (
          <p className="small muted">LINE送信はオフです（未接続）。下の返信文をコピーして、公式LINEのチャットから送ってください（チャットからの送信は無料）。</p>
        ) : !s.line_user_id ? (
          <p className="small muted">このお客様はLINEアプリ外から予約したためLINE IDが分かりません。下の返信文をコピーして手動で送ってください。</p>
        ) : (
          <>
            <p className="small muted">ボタンを押した時だけ1通送ります（無料プランの月間通数を消費します）。</p>
            <div className="row">
              {lineKinds.map((k) => {
                const sent = alreadySent(notices, k, s);
                const blocked = sendBlockReason(k, s, cfg);
                return (
                  <form key={k} action={sendLineNoticeAction}>
                    <input type="hidden" name="slotId" value={s.id} />
                    <input type="hidden" name="kind" value={k} />
                    {sent ? (
                      <span className="badge badge-confirmed">{LINE_KIND_LABEL[k]}：送信済み</span>
                    ) : blocked ? (
                      <span className="small muted">{LINE_KIND_LABEL[k]}：{blocked}</span>
                    ) : (
                      <SubmitButton className="btn btn-small btn-coral" confirmText={`${name} 様に「${LINE_KIND_LABEL[k]}」をLINEで送信しますか？`}>
                        {LINE_KIND_LABEL[k]}を送る
                      </SubmitButton>
                    )}
                  </form>
                );
              })}
            </div>
          </>
        )}
        <h2 style={{ marginTop: 16 }}>返信文（コピー用）</h2>
        {s.status !== "cancelled" && <CopyBox title="予約確定のお知らせ" text={confirmedMessage({ name, start: s.starts_at, end: s.ends_at, menuName })} />}
        {s.status !== "cancelled" && <CopyBox title="日時変更のお知らせ" text={changedMessage({ name, start: s.starts_at, end: s.ends_at, menuName })} />}
        <CopyBox title="キャンセルのお知らせ" text={cancelledMessage({ name, start: s.starts_at })} />
      </section>
    </>
  );
}
