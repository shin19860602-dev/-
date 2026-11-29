import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { acquireLock, defaultDataDir, runMigrations } from "@/lib/db";
import { decryptBackup, isEncryptedBackup } from "@/lib/backupCrypto";
import { loadLocalEnv } from "./loadEnv";

// 復元：バックアップファイルからDBを戻す。今のデータは削除せず、別名フォルダに退避する。
// 使い方: npm run restore -- "バックアップファイルの場所"
// 暗号化バックアップ（.enc）は BACKUP_PASSPHRASE で復号する。
// ※開発サーバーを止めてから実行すること。
async function main() {
  loadLocalEnv();
  const file = process.argv[2];
  if (!file || !fs.existsSync(file)) throw new Error("復元するバックアップファイルを指定してください（例: npm run restore -- backups/xxx.tar.gz）");
  let data: Buffer = fs.readFileSync(file);
  // 先に復号を確認してから、今のデータを退避する（合言葉違いで退避だけ起きないように）
  if (isEncryptedBackup(data)) data = decryptBackup(data, process.env.BACKUP_PASSPHRASE ?? "");

  const dir = defaultDataDir();
  acquireLock(dir);
  if (fs.existsSync(dir)) {
    const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
    const moved = path.join(path.dirname(dir), `pgdata.before-restore-${stamp}`);
    fs.renameSync(dir, moved);
    console.log(`今のデータを退避しました: ${moved}`);
  }
  const db = new PGlite({ dataDir: dir, loadDataDir: new Blob([new Uint8Array(data)]), extensions: { btree_gist } });
  await runMigrations(db);
  const n = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM reservation_requests");
  await db.close();
  console.log(`復元しました（予約リクエスト ${n.rows[0].n} 件）。保存先: ${dir}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
