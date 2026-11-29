import fs from "node:fs";
import crypto from "node:crypto";

// Googleドライブへのバックアップ設定。
// 「Googleドライブ パソコン版」アプリが同期しているフォルダを保存先にする（APIキー等は不要）。
// 使い方: npm run backup:setup -- "G:\マイドライブ\ちゅらり予約バックアップ"
// ・保存先フォルダ（BACKUP_DIR）と、暗号化の合言葉（BACKUP_PASSPHRASE）を .env.local に追記する
// ・合言葉は画面に1回だけ表示する。チャット等には貼らず、バックアップとは別の場所に保管すること

const file = ".env.local";
const target = process.argv[2];

if (!fs.existsSync(file)) {
  console.log("先に npm run setup を実行してください。");
  process.exit(1);
}
if (!target) {
  console.log('保存先フォルダを指定してください（例: npm run backup:setup -- "G:\\マイドライブ\\ちゅらり予約バックアップ"）');
  process.exit(1);
}
if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
  console.log(`フォルダが見つかりません: ${target}`);
  console.log("Googleドライブのアプリが起動しているか、フォルダを作成済みか確認してください。");
  process.exit(1);
}
if (target.includes("'") || target.includes("\n")) {
  console.log("フォルダ名に ' や改行を含めないでください。");
  process.exit(1);
}

const current = fs.readFileSync(file, "utf8");
const lines = current.split(/\r?\n/).filter((l) => !l.startsWith("BACKUP_DIR="));
let newPassphrase: string | null = null;
if (!lines.some((l) => l.startsWith("BACKUP_PASSPHRASE="))) {
  newPassphrase = crypto.randomBytes(24).toString("base64url");
  lines.push("# バックアップ暗号化の合言葉。無くすと暗号化バックアップを復元できない", `BACKUP_PASSPHRASE=${newPassphrase}`);
}
lines.push(`BACKUP_DIR='${target}'`, "");
fs.writeFileSync(file, lines.join("\n").replace(/\n{3,}/g, "\n\n"), { mode: 0o600 });

console.log(`バックアップの保存先を設定しました: ${target}`);
if (newPassphrase) {
  console.log("");
  console.log(`  暗号化の合言葉 : ${newPassphrase}`);
  console.log("");
  console.log("※この合言葉は1回しか表示されません。紙やパスワード管理アプリなど、");
  console.log("  Googleドライブとは別の安全な場所に保管してください（無くすと復元できません）。");
} else {
  console.log("暗号化の合言葉は、すでに設定済みのものを使います。");
}
