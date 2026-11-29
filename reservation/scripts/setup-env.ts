import fs from "node:fs";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";

// 初期設定：.env.local（秘密情報のファイル。Gitには入らない）を作る。
// 管理者パスワードはランダムに作り、この画面に1回だけ表示する。チャット等には貼らないこと。
const file = ".env.local";

if (fs.existsSync(file)) {
  console.log(".env.local はすでにあります。上書きしません。");
  console.log("パスワードを作り直す場合は、.env.local を別名に変えてから再実行してください。");
  process.exit(0);
}

const password = crypto.randomBytes(9).toString("base64url"); // 12文字
const hash = bcrypt.hashSync(password, 12);
const lines = [
  "# ちゅら：re 予約システム（ローカル用）の秘密設定。このファイルは他人に見せない・Gitに入れない。",
  `SESSION_SECRET=${crypto.randomBytes(48).toString("base64url")}`,
  "ADMIN_LOGIN_ID=owner",
  "# パスワードのハッシュ（元のパスワードは保存しない）。$記号の誤変換を防ぐためBase64で保存",
  `ADMIN_PASSWORD_HASH_B64=${Buffer.from(hash).toString("base64")}`,
  "# デモ表示（false にするとデモの帯を消す）",
  "DEMO_MODE=true",
  "# HTTPSで公開する時だけ true",
  "COOKIE_SECURE=false",
  "",
];
fs.writeFileSync(file, lines.join("\n"), { mode: 0o600 });
console.log("初期設定ファイル .env.local を作成しました。");
console.log("");
console.log("  管理者ログインID : owner");
console.log(`  管理者パスワード : ${password}`);
console.log("");
console.log("※パスワードはこの1回しか表示されません。メモして安全な場所に保管してください。");
