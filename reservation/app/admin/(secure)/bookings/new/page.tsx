import { requireAdmin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listMenus } from "@/lib/settings";
import { isValidDateStr, isValidTimeStr, todayJst } from "@/lib/time";
import { createBookingAction } from "../../../actions";
import { Flash } from "../../../Flash";
import { SubmitButton } from "../../../ui";

// 電話や店頭で受けた予約を、管理者が直接登録する画面
export default async function NewBooking({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const menus = await listMenus(await getDb());
  const date = typeof sp.date === "string" && isValidDateStr(sp.date) ? sp.date : todayJst();
  const time = typeof sp.time === "string" && isValidTimeStr(sp.time) ? sp.time : "";
  return (
    <>
      <h1>予約を登録</h1>
      <Flash sp={sp} />
      <form action={createBookingAction} className="card" style={{ maxWidth: 640 }}>
        <div className="form-grid">
          <div>
            <label>日付<span className="req">必須</span></label>
            <input type="date" name="date" defaultValue={date} required />
          </div>
          <div>
            <label>開始時刻<span className="req">必須</span></label>
            <input type="time" name="time" step={300} defaultValue={time} required />
          </div>
          <div>
            <label>所要時間（分）<span className="req">必須</span></label>
            <input type="number" name="durationMinutes" min={5} max={600} step={5} required placeholder="例: 30" />
          </div>
        </div>
        <label>お名前<span className="req">必須</span></label>
        <input type="text" name="customerName" maxLength={50} required />
        <label>電話番号<span className="opt">任意</span></label>
        <input type="tel" name="phone" maxLength={20} />
        <label>メニュー<span className="opt">任意</span></label>
        <input type="text" name="menuName" list="menu-list" maxLength={200} />
        <datalist id="menu-list">
          {menus.map((m) => (
            <option key={m.id} value={m.name} />
          ))}
        </datalist>
        <label>メモ<span className="opt">任意</span></label>
        <textarea name="note" rows={3} maxLength={500} />
        <div style={{ margin: "14px 0" }}>
          <label className="check-line">
            <input type="checkbox" name="salonboardChecked" required />
            <span>サロンボードでも、この時間が空いていることを確認しました</span>
          </label>
        </div>
        <SubmitButton>登録する</SubmitButton>
      </form>
    </>
  );
}
