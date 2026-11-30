// データベースの構造（テーブル定義）。
// ローカルデモは組み込みPostgreSQL（PGlite）、本番はSupabase等のPostgreSQLで同じSQLを使える。
// 既存の売上管理アプリのDBとは別のDBに作る（既存の本番DBは変更しない）。
// 一度適用した移行（version）は書き換えず、変更は新しい version を追加して行う。

export interface Migration {
  version: string;
  sql: string;
}

export const migrations: Migration[] = [
  {
    version: "001_init",
    sql: /* sql */ `
-- 「同じ担当者の時間が重なる予約」をDBで拒否する排他制約に必要な拡張
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- メニュー（料金・所要時間は確認できた値だけを入れる。未確認は NULL）
CREATE TABLE menus (
  id               serial PRIMARY KEY,
  name             text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  description      text,
  price_yen        integer CHECK (price_yen IS NULL OR price_yen >= 0),
  duration_minutes integer CHECK (duration_minutes IS NULL OR (duration_minutes BETWEEN 5 AND 600)),
  is_published     boolean NOT NULL DEFAULT false,  -- お客様の予約画面に表示するか
  sort_order       integer NOT NULL DEFAULT 0,
  admin_note       text,                             -- 管理者だけが見るメモ（出典・未確認事項など）
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

-- 店舗設定（受付時間など）。値はJSON。
CREATE TABLE settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- お客様からの「予約リクエスト」。希望日時はまだ枠を占有しない（確定前）。
CREATE TABLE reservation_requests (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  public_code           text NOT NULL UNIQUE,          -- お客様に伝える受付番号
  idempotency_key       uuid NOT NULL UNIQUE,          -- 二重送信の防止（同じ送信は1件だけ保存）
  store_code            text NOT NULL DEFAULT 'chura-re',
  status                text NOT NULL DEFAULT 'received'
                        CHECK (status IN ('received', 'reviewing', 'confirmed', 'cancelled')),
  menu_id               integer REFERENCES menus(id),
  menu_name             text NOT NULL,                 -- 送信時点のメニュー名（後でメニューが変わっても残る）
  menu_price_yen        integer,
  menu_duration_minutes integer,
  wish1_at              timestamptz NOT NULL,
  wish2_at              timestamptz,
  wish3_at              timestamptz,
  customer_name         text NOT NULL,
  customer_kana         text,
  phone                 text NOT NULL,
  line_name             text,
  visit_type            text CHECK (visit_type IN ('first', 'repeat')),
  message               text,
  ip_hash               text,                          -- 大量送信対策用（IPそのものは保存しない）
  booking_id            uuid,                          -- 確定した予約枠
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CHECK (wish2_at IS NULL OR wish2_at <> wish1_at),
  CHECK (wish3_at IS NULL OR (wish3_at <> wish1_at AND wish3_at IS DISTINCT FROM wish2_at))
);
CREATE INDEX reservation_requests_status_idx ON reservation_requests (status, created_at DESC);
CREATE INDEX reservation_requests_ip_idx ON reservation_requests (ip_hash, created_at);

-- 実際に時間を占有する枠（確定予約と受付停止枠）。
-- 同じ担当者で時間が少しでも重なる有効な枠は、DBの排他制約で登録できない。
-- 判定は開始〜終了の時間全体で行う（[開始, 終了) なので、10:00-10:30 と 10:30-11:00 は重ならない）。
CREATE TABLE schedule_slots (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_code            text NOT NULL DEFAULT 'chura-re',
  staff_code            text NOT NULL DEFAULT 'owner',   -- 施術担当者（現在はオーナー1人）
  kind                  text NOT NULL CHECK (kind IN ('booking', 'block')),
  status                text NOT NULL CHECK (status IN ('confirmed', 'visited', 'cancelled')),
  starts_at             timestamptz NOT NULL,
  ends_at               timestamptz NOT NULL,
  request_id            uuid UNIQUE REFERENCES reservation_requests(id),
  customer_name         text,
  phone                 text,
  menu_name             text,
  note                  text,
  block_reason          text,
  salonboard_checked    boolean NOT NULL DEFAULT false,  -- 確定前にサロンボードの空きを管理者が確認した
  salonboard_registered boolean NOT NULL DEFAULT false,  -- サロンボードにも登録した（手作業）
  sales_customer_id     text,                            -- 将来: 売上管理アプリの顧客ID（手動で対応付け）
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  CHECK (kind = 'block' OR customer_name IS NOT NULL),
  EXCLUDE USING gist (
    staff_code WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  ) WHERE (status <> 'cancelled')
);
CREATE INDEX schedule_slots_time_idx ON schedule_slots (starts_at);

ALTER TABLE reservation_requests
  ADD CONSTRAINT reservation_requests_booking_fk FOREIGN KEY (booking_id) REFERENCES schedule_slots(id);

-- 操作履歴（誰が・いつ・何をしたか）。氏名や電話番号は記録しない。
CREATE TABLE audit_logs (
  id          bigserial PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  actor       text NOT NULL,
  action      text NOT NULL,
  target_type text,
  target_id   text,
  detail      jsonb
);
CREATE INDEX audit_logs_at_idx ON audit_logs (at DESC);

-- 管理者ログインの試行記録（総当たり対策）
CREATE TABLE admin_login_attempts (
  id      bigserial PRIMARY KEY,
  at      timestamptz NOT NULL DEFAULT now(),
  ip_hash text NOT NULL,
  success boolean NOT NULL
);
CREATE INDEX admin_login_attempts_idx ON admin_login_attempts (ip_hash, at);

-- 将来、売上管理アプリと連携するための対応表（店舗・顧客など）。
-- 顧客は氏名だけで自動統合せず、管理者が確認して手動で登録する前提。
CREATE TABLE external_links (
  id              serial PRIMARY KEY,
  entity_type     text NOT NULL CHECK (entity_type IN ('store', 'customer')),
  local_key       text NOT NULL,
  external_system text NOT NULL,
  external_id     text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entity_type, local_key, external_system)
);
-- 売上管理アプリ側の店舗識別子（slug）は prisma/seed.ts で確認済み: "chura-re"
INSERT INTO external_links (entity_type, local_key, external_system, external_id)
VALUES ('store', 'chura-re', 'sales-app', 'chura-re');
`,
  },
  {
    version: "002_line",
    sql: /* sql */ `
-- LINE連携の準備（LINE公式APIに接続するまでは使われない）
-- お客様が LINE アプリ内（LIFF）から予約ページを開いた場合だけ、LINEのユーザーIDを保存する。
-- ユーザーIDは「プロバイダー」ごとに異なるため、Messaging API と LINEログインのチャネルは同じプロバイダーに作る。
ALTER TABLE reservation_requests ADD COLUMN line_user_id text;
ALTER TABLE schedule_slots ADD COLUMN line_user_id text;

-- LINE送信の記録（二重送信の防止用）。本文や氏名は保存しない。
CREATE TABLE line_notifications (
  id          bigserial PRIMARY KEY,
  slot_id     uuid NOT NULL REFERENCES schedule_slots(id),
  kind        text NOT NULL CHECK (kind IN ('confirmed', 'changed', 'cancelled')),
  dedupe_key  text NOT NULL UNIQUE,     -- 同じ内容のお知らせは1回だけ
  retry_key   uuid NOT NULL,            -- LINE側の再送防止キー（失敗→再試行で同じキーを使う）
  status      text NOT NULL CHECK (status IN ('sending', 'sent', 'failed')),
  error_code  text,
  actor       text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  sent_at     timestamptz
);
`,
  },
];
