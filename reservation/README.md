# ちゅら：re 予約システム（ローカルデモ）

hair salon ちゅら：re（ちゅらり）専用の「予約リクエスト」システムです。
売上管理アプリとは**別のプロジェクト**（このフォルダだけで動きます）。

> ⚠️ 現在は**ローカルデモ**です。LINE・サロンボード・売上管理アプリ・本番DBには接続していません。

仕様・進捗・未実装の一覧は [`docs/開発メモ.md`](docs/開発メモ.md) を見てください。

## はじめて動かす手順

ターミナル（PowerShell など）で、このフォルダに移動してから1つずつ実行します。

1. 必要な部品を入れる：`npm install`
2. 管理者ログイン情報を作る：`npm run setup`
   - 画面に出る**パスワードをメモ**してください（1回しか表示されません）。
3. 架空のデモデータを入れる：`npm run seed:demo`
4. 起動する：`npm run dev`
5. ブラウザで開く
   - お客様画面：http://localhost:3100/reserve
   - 管理画面：http://localhost:3100/admin （ID は `owner`）

## よく使うコマンド

| やりたいこと | コマンド |
| --- | --- |
| 起動 | `npm run dev` |
| テスト | `npm test` |
| バックアップ（サーバー停止中に） | `npm run backup` |
| 復元（サーバー停止中に） | `npm run restore -- backups/ファイル名.tar.gz` |
| Googleドライブへのバックアップ設定（1回だけ） | `npm run backup:setup -- "G:\マイドライブ\ちゅらり予約バックアップ"` |
| デモデータを作り直す（今のデータは退避） | `npm run seed:demo -- --reset` |
| 本番用SQLの表示（実行はしない） | `npm run db:sql` |

## データの保存先

- `data/pgdata` フォルダ（PC内で動く PostgreSQL「PGlite」）
- **再起動してもデータは残ります。** フォルダを消すと消えます。
- `npm run backup:setup` をしておくと、`npm run backup` で**暗号化したバックアップ**をGoogleドライブの同期フォルダに保存します（詳しくは開発メモの「7. バックアップと復元」）。
- `data/`・`backups/`・`.env.local` は個人情報や秘密情報を含むため Git には入りません。
