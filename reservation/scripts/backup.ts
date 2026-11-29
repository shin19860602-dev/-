import fs from "node:fs";
import path from "node:path";
import { defaultDataDir, openDb } from "@/lib/db";

// バックアップ：DBの中身を backups/ フォルダに1つのファイル（.tar.gz）として保存する。
// ※開発サーバーを止めてから実行すること。バックアップには個人情報が含まれるため、取り扱いに注意。
async function main() {
  const dir = defaultDataDir();
  if (!fs.existsSync(dir)) throw new Error(`データが見つかりません: ${dir}`);
  const db = await openDb(dir);
  const blob = await db.dumpDataDir("gzip");
  await db.close();
  fs.mkdirSync("backups", { recursive: true });
  const stamp = new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const out = path.join("backups", `chura-reservation-${stamp}.tar.gz`);
  fs.writeFileSync(out, Buffer.from(await blob.arrayBuffer()));
  console.log(`バックアップを保存しました: ${out}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
