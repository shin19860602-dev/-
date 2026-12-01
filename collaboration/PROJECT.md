# プロジェクトの共通情報

## 対象

美容室・まつ毛サロンの売上、ダッシュボード、集計、カルテ、給与等を扱う管理アプリ。

- 作業ルート：この collaboration フォルダの親ディレクトリ。
- GitHub： https://github.com/shin19860602-dev/-.git
- 本番： https://topaz-five-90.vercel.app/
- 構成：Next.js / React / TypeScript / Prisma。バージョンは package.json を確認する。
- 店舗：hairsalon ちゅら：re、hairsalon shell valley、private salon Lien。

## 売上の共通定義

- Visit.amount：ポイントを除いた技術売上の登録額。
- Visit.pointAmount：技術売上のポイント分（nullは0）。
- Visit.productAmount：商品売上（nullは0）。
- 技術売上合計 = amount + pointAmount。
- 売上合計 = 技術売上合計 + productAmount。
- ポイントは技術売上に含め、「うちポイント」として内訳を示す。
- 合計や平均でポイントを二重加算しない。
- 現金・クレジットの支払方法別集計にはポイントを混ぜない。
- 表示を直すために、保存済み amount へポイントを加算して更新しない。

## 閲覧権限の要件

「リベ大」の閲覧利用では、全店舗の売上・ダッシュボード・集計と
毎月のスタッフ給与を確認できること。変更操作、設定、給与の貯金等は対象外。
これは要件の記録であり、権限確認済みの保証ではない。変更時に実装を検証する。

## 別プロジェクト

予約システムは独立して作り、将来の連携を考慮する方針。
`D:\ライン予約` は別の作業候補としてユーザー環境にあるが、
この管理アプリとの連携状態は未確認。指示なく統合・移動しない。
