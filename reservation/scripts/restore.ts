import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { acquireLock, defaultDataDir, runMigrations } from "@/lib/db";

// 復元：バックアップファイルからDBを戻す。今のデータは削除せず、別名フォルダに退避する。
// 使い方: npm run restore -- backups/chura-reservation-20261201-1000.tar.gz
// ※開発サーバーを止めてから実行すること。
async function main() {
  const file = process.argv[2];
  if (!file || !fs.existsSync(file)) throw new Error("復元するバックアップファイルを指定してください（例: npm run restore -- backups/xxx.tar.gz）");
  const dir = defaultDataDir();
  acquireLock(dir);
  if (fs.existsSync(dir)) {
    const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
    const moved = path.join(path.dirname(dir), `pgdata.before-restore-${stamp}`);
    fs.renameSync(dir, moved);
    console.log(`今のデータを退避しました: ${moved}`);
  }
  const blob = new Blob([fs.readFileSync(file)]);
  const db = new PGlite({ dataDir: dir, loadDataDir: blob, extensions: { btree_gist } });
  await runMigrations(db);
  const n = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM reservation_requests");
  await db.close();
  console.log(`復元しました（予約リクエスト ${n.rows[0].n} 件）。保存先: ${dir}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
