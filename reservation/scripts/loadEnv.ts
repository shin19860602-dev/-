import fs from "node:fs";

// コマンド（npm run backup 等）でも .env.local の設定を読む。
// すでに設定されている環境変数は上書きしない。
export function loadLocalEnv() {
  if (fs.existsSync(".env.local")) process.loadEnvFile(".env.local");
}
