import { redirect } from "next/navigation";
import { authConfigError, getAdminSession } from "@/lib/auth";
import { loginAction } from "../actions";
import { Flash } from "../Flash";
import { SubmitButton } from "../ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "管理者ログイン | ちゅら：re 予約管理" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const configError = authConfigError();
  const session = await getAdminSession();
  if (session?.isAdmin) redirect("/admin/requests");

  return (
    <main className="c-wrap" style={{ paddingTop: 40, maxWidth: 420 }}>
      <h1 style={{ fontSize: 20, textAlign: "center" }}>ちゅら：re 予約管理</h1>
      <p className="muted small" style={{ textAlign: "center" }}>管理者専用のページです</p>
      <Flash sp={sp} />
      {configError ? (
        <div className="notice notice-danger">
          初期設定が必要です（{configError}）。<br />
          ターミナルで <code>npm run setup</code> を実行し、開発サーバーを再起動してください。
        </div>
      ) : (
        <form action={loginAction} className="card">
          <label htmlFor="loginId">ログインID</label>
          <input id="loginId" name="loginId" type="text" autoComplete="username" required />
          <label htmlFor="password">パスワード</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required />
          <div style={{ marginTop: 18 }}>
            <SubmitButton className="btn btn-block">ログイン</SubmitButton>
          </div>
        </form>
      )}
    </main>
  );
}
