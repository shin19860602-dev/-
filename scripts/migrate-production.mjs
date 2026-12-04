// Vercel の本番ビルド時だけ、未適用のマイグレーション（テーブル追加など）を本番DBへ適用する。
// プレビュー（main 以外のブランチ）やローカルのビルドでは何もしない。
// 失敗した場合はビルドが止まり、本番は直前の版のまま動き続ける。
import { execSync } from "node:child_process";

if (process.env.VERCEL_ENV === "production") {
  console.log("[migrate-production] prisma migrate deploy を実行します");
  execSync("npx prisma migrate deploy", { stdio: "inherit" });
} else {
  console.log(`[migrate-production] VERCEL_ENV=${process.env.VERCEL_ENV ?? "(なし)"} のためスキップ`);
}
