import type { Queryable } from "@/lib/db";

// 受付時間の設定。実際の営業時間・定休日は未確認のため、初期状態では「未設定」。
// 未設定の間は、お客様画面で予約リクエストを受け付けない（推測の時間で受け付けないため）。
export interface ReceptionSettings {
  open: string; // "HH:MM" 受付開始（この時刻から施術開始できる）
  close: string; // "HH:MM" 施術終了の上限
  closedWeekdays: number[]; // 0=日曜〜6=土曜
  isConfirmed: boolean; // オーナーが実際の営業時間として確認済みか（falseなら管理画面に注意を表示）
  maxDaysAhead: number; // 何日先までリクエストを受け付けるか
  slotMinutes: number; // 希望時刻の刻み（分）
}

export const RECEPTION_KEY = "reception";

export async function getReception(db: Queryable): Promise<ReceptionSettings | null> {
  const r = await db.query<{ value: ReceptionSettings }>("SELECT value FROM settings WHERE key = $1", [RECEPTION_KEY]);
  return r.rows[0]?.value ?? null;
}

export async function saveReception(db: Queryable, value: ReceptionSettings): Promise<void> {
  await db.query(
    `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [RECEPTION_KEY, JSON.stringify(value)],
  );
}

export interface Menu {
  id: number;
  name: string;
  description: string | null;
  price_yen: number | null;
  duration_minutes: number | null;
  is_published: boolean;
  sort_order: number;
  admin_note: string | null;
}

export async function listMenus(db: Queryable, opts: { publishedOnly?: boolean } = {}): Promise<Menu[]> {
  const where = opts.publishedOnly ? "WHERE is_published" : "";
  const r = await db.query<Menu>(
    `SELECT id, name, description, price_yen, duration_minutes, is_published, sort_order, admin_note
     FROM menus ${where} ORDER BY sort_order, id`,
  );
  return r.rows;
}

/** お客様画面に渡すメニュー情報（管理者メモは含めない） */
export function publicMenu(m: Menu) {
  return {
    id: m.id,
    name: m.name,
    description: m.description,
    priceYen: m.price_yen,
    durationMinutes: m.duration_minutes,
  };
}
export type PublicMenu = ReturnType<typeof publicMenu>;
