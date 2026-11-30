import { requireAdmin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getReception, listMenus } from "@/lib/settings";
import { canSend, lineConfig } from "@/lib/line";
import { saveMenuAction, saveReceptionAction } from "../../actions";
import { Flash } from "../../Flash";
import { SubmitButton } from "../../ui";

const WD = ["日", "月", "火", "水", "木", "金", "土"];

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const db = await getDb();
  const [reception, menus] = await Promise.all([getReception(db), listMenus(db)]);
  const line = lineConfig();

  return (
    <>
      <h1>設定</h1>
      <Flash sp={sp} />

      <section className="card">
        <h2>受付時間（お客様が希望日時として選べる範囲）</h2>
        {!reception && <div className="notice notice-danger small">未設定です。未設定の間は、お客様画面で予約リクエストを受け付けません。</div>}
        {reception && !reception.isConfirmed && (
          <div className="notice notice-sun small">現在の値は<b>仮設定</b>です。実際の営業時間・定休日を確認したら、値を直して「確認済み」にチェックしてください。</div>
        )}
        <form action={saveReceptionAction}>
          <div className="form-grid">
            <div>
              <label>受付開始（最初の施術開始）</label>
              <input type="time" name="open" step={900} defaultValue={reception?.open ?? ""} required />
            </div>
            <div>
              <label>施術終了の上限</label>
              <input type="time" name="close" step={900} defaultValue={reception?.close ?? ""} required />
            </div>
            <div>
              <label>時間の刻み（分）</label>
              <select name="slotMinutes" defaultValue={String(reception?.slotMinutes ?? 30)}>
                <option value="15">15</option>
                <option value="30">30</option>
                <option value="60">60</option>
              </select>
            </div>
            <div>
              <label>何日先まで受付</label>
              <input type="number" name="maxDaysAhead" min={1} max={180} defaultValue={reception?.maxDaysAhead ?? 60} required />
            </div>
          </div>
          <label>お休みの曜日（毎週）</label>
          <div className="row">
            {WD.map((w, i) => (
              <label key={i} className="check-line" style={{ margin: 0 }}>
                <input type="checkbox" name="closedWeekdays" value={i} defaultChecked={reception?.closedWeekdays.includes(i)} />
                <span>{w}</span>
              </label>
            ))}
          </div>
          <label className="check-line" style={{ marginTop: 14 }}>
            <input type="checkbox" name="isConfirmed" defaultChecked={reception?.isConfirmed} />
            <span>実際の営業時間・定休日として確認済み</span>
          </label>
          <div style={{ marginTop: 12 }}>
            <SubmitButton>受付時間を保存</SubmitButton>
          </div>
        </form>
      </section>

      <section className="card">
        <h2>メニュー</h2>
        <p className="small muted">
          料金・所要時間は確認できた値だけを入力してください（空欄＝未設定。お客様には「店頭でご案内」「ご相談」と表示）。
          「公開」にしたメニューだけがお客様画面に表示されます。
        </p>
        <div className="table-scroll">
          <table className="simple">
            <thead>
              <tr><th>メニュー名・説明・管理メモ</th><th>料金(円)</th><th>所要時間(分)</th><th>表示順</th><th>公開</th><th></th></tr>
            </thead>
            <tbody>
              {menus.map((m) => (
                <tr key={m.id}>
                  <td colSpan={6} style={{ padding: 0 }}>
                    <form action={saveMenuAction} style={{ display: "grid", gridTemplateColumns: "minmax(260px,3fr) 1fr 1fr 0.7fr 0.6fr auto", gap: 8, padding: 8, alignItems: "start" }}>
                      <input type="hidden" name="id" value={m.id} />
                      <div>
                        <input type="text" name="name" defaultValue={m.name} required maxLength={200} />
                        <input type="text" name="description" defaultValue={m.description ?? ""} placeholder="説明（任意）" maxLength={300} style={{ marginTop: 4 }} />
                        <input type="text" name="adminNote" defaultValue={m.admin_note ?? ""} placeholder="管理メモ（お客様には非表示）" maxLength={300} style={{ marginTop: 4 }} />
                      </div>
                      <input type="number" name="priceYen" min={0} defaultValue={m.price_yen ?? ""} placeholder="未設定" />
                      <input type="number" name="durationMinutes" min={5} max={600} step={5} defaultValue={m.duration_minutes ?? ""} placeholder="未設定" />
                      <input type="number" name="sortOrder" min={0} defaultValue={m.sort_order} />
                      <input type="checkbox" name="isPublished" defaultChecked={m.is_published} style={{ width: 22, height: 22, marginTop: 12 }} aria-label="公開" />
                      <SubmitButton className="btn btn-small">保存</SubmitButton>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h2 style={{ marginTop: 16 }}>メニューを追加</h2>
        <form action={saveMenuAction} className="form-grid">
          <div style={{ gridColumn: "1 / -1" }}>
            <label>メニュー名</label>
            <input type="text" name="name" required maxLength={200} />
          </div>
          <div>
            <label>料金(円)</label>
            <input type="number" name="priceYen" min={0} placeholder="未設定" />
          </div>
          <div>
            <label>所要時間(分)</label>
            <input type="number" name="durationMinutes" min={5} max={600} step={5} placeholder="未設定" />
          </div>
          <div>
            <label>表示順</label>
            <input type="number" name="sortOrder" min={0} defaultValue={100} />
          </div>
          <div>
            <label className="check-line" style={{ marginTop: 40 }}>
              <input type="checkbox" name="isPublished" />
              <span>公開</span>
            </label>
          </div>
          <div style={{ gridColumn: "1 / -1", marginTop: 8 }}>
            <SubmitButton>追加する</SubmitButton>
          </div>
        </form>
      </section>

      <section className="card">
        <h2>外部連携の状態</h2>
        <table className="simple">
          <tbody>
            <tr>
              <th>LINE公式アカウント</th>
              <td>
                送信：{canSend(line) ? "オン（管理者がボタンを押した時だけ送信）" : "オフ（返信文をコピーして手動で送信）"}
                <br />
                LINEアプリ内での予約受付（LIFF）：{line.liffId && line.loginChannelId ? "設定あり" : "未設定"}
              </td>
            </tr>
            <tr><th>サロンボード</th><td>自動連携なし（管理者が手動で確認・登録）</td></tr>
            <tr><th>売上管理アプリ</th><td>未接続（店舗の対応表のみ準備済み：chura-re）</td></tr>
          </tbody>
        </table>
      </section>
    </>
  );
}
