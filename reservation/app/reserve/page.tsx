import { getDb } from "@/lib/db";
import { lineConfig } from "@/lib/line";
import { getReception, listMenus, publicMenu } from "@/lib/settings";
import { todayJst } from "@/lib/time";
import { Hero } from "./Decor";
import ReserveWizard from "./ReserveWizard";

// お客様向けの予約リクエスト画面。
// ここで渡すのは公開メニューと受付時間だけ。他のお客様の予約や個人情報は一切渡さない。
export const dynamic = "force-dynamic";

export default async function ReservePage() {
  const db = await getDb();
  const [menus, reception] = await Promise.all([listMenus(db, { publishedOnly: true }), getReception(db)]);
  const isDemo = process.env.DEMO_MODE !== "false";

  return (
    <>
      {isDemo && <div className="demo-strip">これはローカルのデモ画面です。送信しても実際の予約にはなりません。</div>}
      <Hero />
      <main className="c-wrap">
        {!reception || menus.length === 0 ? (
          <div className="card">
            <p>現在、オンラインでの予約リクエストは準備中です。</p>
            <p>お手数ですが、LINEのトークでご希望の日時とメニューをお送りください。</p>
          </div>
        ) : (
          <ReserveWizard
            menus={menus.map(publicMenu)}
            reception={{
              open: reception.open,
              close: reception.close,
              closedWeekdays: reception.closedWeekdays,
              maxDaysAhead: reception.maxDaysAhead,
              slotMinutes: reception.slotMinutes,
            }}
            today={todayJst()}
            liffId={lineConfig().liffId}
          />
        )}
      </main>
    </>
  );
}
