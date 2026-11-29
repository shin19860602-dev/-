import { requireAdmin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listSlotsBetween } from "@/lib/reservations";
import { addDays, formatJstRange, jstToDate, todayJst } from "@/lib/time";
import { createBlockAction, setSlotStatusAction } from "../../actions";
import { Flash } from "../../Flash";
import { SubmitButton } from "../../ui";

// 休憩・私用・臨時休業など、予約を入れない時間（受付停止枠）
export default async function BlocksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const today = todayJst();
  const slots = await listSlotsBetween(await getDb(), jstToDate(today, "00:00"), jstToDate(addDays(today, 180), "00:00"));
  const blocks = slots.filter((s) => s.kind === "block");
  return (
    <>
      <h1>受付停止枠</h1>
      <Flash sp={sp} />
      <p className="small muted">
        休憩・私用・臨時休業などで予約を入れない時間を登録します。確定予約と重なる時間には登録できません。
        定休日や毎日の営業時間外は「設定」の受付時間で管理します。
      </p>
      <form action={createBlockAction} className="card" style={{ maxWidth: 640 }}>
        <div className="form-grid">
          <div>
            <label>日付</label>
            <input type="date" name="date" defaultValue={today} required />
          </div>
          <div>
            <label>開始</label>
            <input type="time" name="startTime" step={300} required />
          </div>
          <div>
            <label>終了</label>
            <input type="time" name="endTime" step={300} required />
          </div>
        </div>
        <label>理由（管理者のみ表示）</label>
        <input type="text" name="reason" maxLength={100} placeholder="例: 休憩、私用" />
        <div style={{ marginTop: 12 }}>
          <SubmitButton>登録する</SubmitButton>
        </div>
      </form>
      <h2>今後の受付停止枠</h2>
      {blocks.length === 0 ? (
        <p className="muted">登録はありません。</p>
      ) : (
        <div className="table-scroll">
          <table className="simple">
            <thead>
              <tr><th>日時</th><th>理由</th><th></th></tr>
            </thead>
            <tbody>
              {blocks.map((b) => (
                <tr key={b.id}>
                  <td>{formatJstRange(b.starts_at, b.ends_at)}</td>
                  <td>{b.block_reason}</td>
                  <td>
                    <form action={setSlotStatusAction}>
                      <input type="hidden" name="slotId" value={b.id} />
                      <input type="hidden" name="status" value="cancelled" />
                      <input type="hidden" name="returnTo" value="/admin/blocks" />
                      <SubmitButton className="btn btn-small btn-danger" confirmText="この受付停止枠を解除しますか？">解除</SubmitButton>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
