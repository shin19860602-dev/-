import { migrations } from "@/db/migrations";

// 本番用PostgreSQL（Supabase等）に適用するSQLを表示する。実行はしない。
// 使い方: npm run db:sql > schema.sql   （内容を確認してから、承認を得て本番用の新しいDBに適用する）
console.log("-- ちゅら：re 予約システム テーブル定義（既存の売上管理アプリのDBとは別のDB/スキーマに適用すること）");
console.log("CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());");
for (const m of migrations) {
  console.log(`\n-- migration: ${m.version}\nBEGIN;\n${m.sql.trim()}\nINSERT INTO schema_migrations (version) VALUES ('${m.version}');\nCOMMIT;`);
}
