import fs from "node:fs";
import path from "node:path";
import { defaultDataDir, openDb } from "@/lib/db";
import { encryptBackup } from "@/lib/backupCrypto";
import { loadLocalEnv } from "./loadEnv";

// バックアップ：DBの中身を1つのファイルにして保存する。
// ・BACKUP_DIR を設定すると、そのフォルダに保存する（例：Googleドライブ パソコン版の同期フォルダ）
// ・BACKUP_PASSPHRASE を設定すると暗号化（.enc）する。BACKUP_DIR を使う場合は暗号化が必須
// ※開発サーバーを止めてから実行すること。
async function main() {
  loadLocalEnv();
  const dir = defaultDataDir();
  if (!fs.existsSync(dir)) throw new Error(`データが見つかりません: ${dir}`);
  const outDir = process.env.BACKUP_DIR || "backups";
  const passphrase = process.env.BACKUP_PASSPHRASE;
  if (process.env.BACKUP_DIR) {
    if (!passphrase) throw new Error("外部フォルダへ保存するには暗号化の合言葉が必要です。npm run backup:setup を実行してください。");
    if (!fs.existsSync(outDir)) throw new Error(`保存先フォルダが見つかりません: ${outDir}（Googleドライブのアプリが起動しているか確認してください）`);
  }

  const db = await openDb(dir);
  const blob = await db.dumpDataDir("gzip");
  await db.close();
  let data: Buffer = Buffer.from(await blob.arrayBuffer());

  const stamp = new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  let name = `chura-reservation-${stamp}.tar.gz`;
  if (passphrase) {
    data = encryptBackup(data, passphrase);
    name += ".enc";
  }
  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, name);
  fs.writeFileSync(out, data);
  console.log(`バックアップを保存しました${passphrase ? "（暗号化済み）" : ""}: ${out}`);
  if (!passphrase) console.log("※暗号化されていません。外部（クラウド等）には置かないでください。");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
