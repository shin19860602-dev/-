import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { logoutAction } from "../actions";

// 管理画面の共通レイアウト。ここで管理者かどうかを確認する（各操作でも個別に確認している）。
export const dynamic = "force-dynamic";
export const metadata = { title: "ちゅら：re 予約管理", robots: { index: false, follow: false } };

export default async function SecureLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  const isDemo = process.env.DEMO_MODE !== "false";
  return (
    <>
      {isDemo && (
        <div className="demo-strip">
          ローカルデモ：架空データです。LINE・サロンボード・売上管理アプリには接続していません。
        </div>
      )}
      <header className="a-top">
        <div className="inner">
          <span className="brand">🌺 ちゅら：re 予約管理</span>
          <nav className="a-nav">
            <Link href="/admin/requests">リクエスト</Link>
            <Link href="/admin/calendar">カレンダー</Link>
            <Link href="/admin/bookings/new">予約登録</Link>
            <Link href="/admin/blocks">受付停止枠</Link>
            <Link href="/admin/settings">設定</Link>
            <Link href="/admin/logs">操作履歴</Link>
          </nav>
          <span className="spacer" />
          <form action={logoutAction}>
            <button type="submit" className="btn btn-small btn-ghost">ログアウト</button>
          </form>
        </div>
      </header>
      <main className="a-main">{children}</main>
    </>
  );
}
