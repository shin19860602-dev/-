import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 組み込みPostgreSQL（PGlite）はWASMファイルを読むため、バンドルせずNode.jsから直接読み込む
  serverExternalPackages: ["@electric-sql/pglite"],
  // 親フォルダ（売上管理アプリ）と混同しないよう、このフォルダをプロジェクトのルートにする
  turbopack: { root: process.cwd() },
  outputFileTracingRoot: process.cwd(),
};

export default nextConfig;
