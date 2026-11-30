import crypto from "node:crypto";
import { pgErrorCode, type Db, type Queryable } from "@/lib/db";
import type { ValidRequest } from "@/lib/validation";
import { addMinutes } from "@/lib/time";

// 予約リクエスト（希望日時）と、実際に時間を占有する枠（確定予約・受付停止枠）を扱う処理。
// 確定・変更・キャンセルの関数は、管理者の認証を通過した処理からだけ呼ぶこと（呼ぶ側で必ず確認する）。

export type RequestStatus = "received" | "reviewing" | "confirmed" | "cancelled";
export type SlotStatus = "confirmed" | "visited" | "cancelled";

export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = {
  received: "受付済み",
  reviewing: "確認中",
  confirmed: "確定",
  cancelled: "キャンセル",
};
export const SLOT_STATUS_LABEL: Record<SlotStatus, string> = {
  confirmed: "確定",
  visited: "来店済み",
  cancelled: "キャンセル",
};

export class SlotConflictError extends Error {
  constructor() {
    super("その時間はすでに他の予約または受付停止枠と重なっています");
    this.name = "SlotConflictError";
  }
}
export class RateLimitError extends Error {
  constructor() {
    super("短時間に送信が続いたため、受付を一時停止しています。時間をおいてお試しいただくか、LINEでご連絡ください");
    this.name = "RateLimitError";
  }
}
export class StateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StateError";
  }
}

export const RATE_LIMIT = { perIpPer10Min: 5, perPhonePerDay: 3 };

export interface RequestRow {
  id: string;
  public_code: string;
  status: RequestStatus;
  menu_id: number | null;
  menu_name: string;
  menu_price_yen: number | null;
  menu_duration_minutes: number | null;
  wish1_at: Date;
  wish2_at: Date | null;
  wish3_at: Date | null;
  customer_name: string;
  customer_kana: string | null;
  phone: string;
  line_name: string | null;
  visit_type: "first" | "repeat" | null;
  message: string | null;
  booking_id: string | null;
  line_user_id: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface SlotRow {
  id: string;
  kind: "booking" | "block";
  status: SlotStatus;
  starts_at: Date;
  ends_at: Date;
  request_id: string | null;
  customer_name: string | null;
  phone: string | null;
  menu_name: string | null;
  note: string | null;
  block_reason: string | null;
  salonboard_checked: boolean;
  salonboard_registered: boolean;
  sales_customer_id: string | null;
  line_user_id: string | null;
  created_at: Date;
}

export function hashIp(ip: string): string {
  const salt = process.env.SESSION_SECRET ?? "local-demo";
  return crypto.createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 32);
}

const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // 見間違えやすい 0/O/1/I/L を除外
function newPublicCode(): string {
  let s = "";
  for (let i = 0; i < 6; i++) s += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
  return `R-${s}`;
}

export async function audit(
  db: Queryable,
  actor: string,
  action: string,
  targetType: string | null,
  targetId: string | null,
  detail?: Record<string, unknown>,
): Promise<void> {
  await db.query("INSERT INTO audit_logs (actor, action, target_type, target_id, detail) VALUES ($1,$2,$3,$4,$5)", [
    actor,
    action,
    targetType,
    targetId,
    detail ? JSON.stringify(detail) : null,
  ]);
}

/**
 * お客様の予約リクエストを保存する。
 * 同じ idempotencyKey での再送信は新しく保存せず、最初の受付番号を返す（二重送信対策）。
 */
export async function createRequest(
  db: Db,
  v: ValidRequest,
  ctx: { ipHash: string; now?: Date; lineUserId?: string | null },
): Promise<{ publicCode: string; duplicated: boolean }> {
  const existing = await db.query<{ public_code: string }>(
    "SELECT public_code FROM reservation_requests WHERE idempotency_key = $1",
    [v.idempotencyKey],
  );
  if (existing.rows[0]) return { publicCode: existing.rows[0].public_code, duplicated: true };

  // ロボットのダミー欄入力は保存しない（相手には成功したように見せる）
  if (v.isBot) return { publicCode: newPublicCode(), duplicated: false };

  const now = ctx.now ?? new Date();
  const ipCount = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM reservation_requests WHERE ip_hash = $1 AND created_at > $2",
    [ctx.ipHash, new Date(now.getTime() - 10 * 60 * 1000)],
  );
  const phoneCount = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM reservation_requests WHERE phone = $1 AND created_at > $2",
    [v.phone, new Date(now.getTime() - 24 * 60 * 60 * 1000)],
  );
  if (ipCount.rows[0].n >= RATE_LIMIT.perIpPer10Min || phoneCount.rows[0].n >= RATE_LIMIT.perPhonePerDay) {
    throw new RateLimitError();
  }

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newPublicCode();
    try {
      const r = await db.query<{ id: string }>(
        `INSERT INTO reservation_requests
          (public_code, idempotency_key, menu_id, menu_name, menu_price_yen, menu_duration_minutes,
           wish1_at, wish2_at, wish3_at, customer_name, customer_kana, phone, line_name, visit_type, message, ip_hash, created_at, updated_at, line_user_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$17,$18)
         RETURNING id`,
        [
          code,
          v.idempotencyKey,
          v.menu.id,
          v.menu.name,
          v.menu.price_yen,
          v.menu.duration_minutes,
          v.wishes[0],
          v.wishes[1] ?? null,
          v.wishes[2] ?? null,
          v.name,
          v.kana || null,
          v.phone,
          v.lineName || null,
          v.visitType,
          v.message || null,
          ctx.ipHash,
          now,
          ctx.lineUserId ?? null,
        ],
      );
      await audit(db, "customer", "request.create", "request", r.rows[0].id, {
        wishes: v.wishes.length,
        line: Boolean(ctx.lineUserId),
      });
      return { publicCode: code, duplicated: false };
    } catch (e) {
      if (pgErrorCode(e) !== "23505") throw e;
      // 同時に同じ送信が届いた場合
      const again = await db.query<{ public_code: string }>(
        "SELECT public_code FROM reservation_requests WHERE idempotency_key = $1",
        [v.idempotencyKey],
      );
      if (again.rows[0]) return { publicCode: again.rows[0].public_code, duplicated: true };
      // 受付番号の偶然の重複 → 番号を変えて再試行
    }
  }
  throw new Error("受付番号を発行できませんでした");
}

export async function listRequests(db: Queryable, statuses?: RequestStatus[]): Promise<RequestRow[]> {
  if (statuses && statuses.length > 0) {
    const r = await db.query<RequestRow>(
      "SELECT * FROM reservation_requests WHERE status = ANY($1::text[]) ORDER BY created_at DESC LIMIT 300",
      [statuses],
    );
    return r.rows;
  }
  return (await db.query<RequestRow>("SELECT * FROM reservation_requests ORDER BY created_at DESC LIMIT 300")).rows;
}

export async function getRequest(db: Queryable, id: string): Promise<RequestRow | null> {
  if (!isUuid(id)) return null;
  return (await db.query<RequestRow>("SELECT * FROM reservation_requests WHERE id = $1", [id])).rows[0] ?? null;
}

export function isUuid(s: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}

export function requestWishes(r: RequestRow): Date[] {
  return [r.wish1_at, r.wish2_at, r.wish3_at].filter((d): d is Date => d instanceof Date);
}

/** 指定時間と重なる有効な枠（確定予約・受付停止枠）を探す */
export async function findConflicts(
  db: Queryable,
  startsAt: Date,
  endsAt: Date,
  excludeSlotId?: string,
): Promise<SlotRow[]> {
  const r = await db.query<SlotRow>(
    `SELECT * FROM schedule_slots
     WHERE staff_code = 'owner' AND status <> 'cancelled'
       AND tstzrange(starts_at, ends_at, '[)') && tstzrange($1, $2, '[)')
       AND ($3::uuid IS NULL OR id <> $3::uuid)
     ORDER BY starts_at`,
    [startsAt, endsAt, excludeSlotId ?? null],
  );
  return r.rows;
}

export async function listSlotsBetween(db: Queryable, from: Date, to: Date, includeCancelled = false): Promise<SlotRow[]> {
  const r = await db.query<SlotRow>(
    `SELECT * FROM schedule_slots
     WHERE starts_at < $2 AND ends_at > $1 ${includeCancelled ? "" : "AND status <> 'cancelled'"}
     ORDER BY starts_at`,
    [from, to],
  );
  return r.rows;
}

export async function getSlot(db: Queryable, id: string): Promise<SlotRow | null> {
  if (!isUuid(id)) return null;
  return (await db.query<SlotRow>("SELECT * FROM schedule_slots WHERE id = $1", [id])).rows[0] ?? null;
}

function assertDuration(minutes: number) {
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 600) {
    throw new StateError("所要時間は5〜600分で指定してください");
  }
}

/** DBの排他制約違反（時間の重なり）を分かりやすいエラーに変換 */
async function mapConflict<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (pgErrorCode(e) === "23P01") throw new SlotConflictError();
    throw e;
  }
}

/**
 * 予約リクエストを、指定した日時で確定する（管理者のみ）。
 * 時間の重なりはDBの排他制約で最終判定するため、同時に2つ確定しようとしても片方は失敗する。
 */
export async function confirmRequest(
  db: Db,
  p: { requestId: string; startsAt: Date; durationMinutes: number; salonboardChecked: boolean; actor: string },
): Promise<string> {
  assertDuration(p.durationMinutes);
  if (!p.salonboardChecked) throw new StateError("サロンボードで同じ時間が空いているか確認してください");
  const endsAt = addMinutes(p.startsAt, p.durationMinutes);
  return mapConflict(() =>
    db.transaction(async (tx) => {
      const req = (
        await tx.query<RequestRow>("SELECT * FROM reservation_requests WHERE id = $1 FOR UPDATE", [p.requestId])
      ).rows[0];
      if (!req) throw new StateError("予約リクエストが見つかりません");
      if (req.status !== "received" && req.status !== "reviewing") {
        throw new StateError(`このリクエストは「${REQUEST_STATUS_LABEL[req.status]}」のため確定できません`);
      }
      const slot = await tx.query<{ id: string }>(
        `INSERT INTO schedule_slots
           (kind, status, starts_at, ends_at, request_id, customer_name, phone, menu_name, note, salonboard_checked, line_user_id)
         VALUES ('booking', 'confirmed', $1, $2, $3, $4, $5, $6, $7, true, $8)
         RETURNING id`,
        [p.startsAt, endsAt, req.id, req.customer_name, req.phone, req.menu_name, req.message, req.line_user_id],
      );
      const slotId = slot.rows[0].id;
      await tx.query(
        "UPDATE reservation_requests SET status = 'confirmed', booking_id = $1, updated_at = now() WHERE id = $2",
        [slotId, req.id],
      );
      await audit(tx, p.actor, "request.confirm", "request", req.id, {
        slotId,
        startsAt: p.startsAt.toISOString(),
        durationMinutes: p.durationMinutes,
      });
      return slotId;
    }),
  );
}

/** リクエストの状態変更（確認中にする／お断り・キャンセル）。確定は confirmRequest で行う。 */
export async function setRequestStatus(
  db: Db,
  p: { requestId: string; status: "received" | "reviewing" | "cancelled"; actor: string },
): Promise<void> {
  await db.transaction(async (tx) => {
    const req = (
      await tx.query<RequestRow>("SELECT * FROM reservation_requests WHERE id = $1 FOR UPDATE", [p.requestId])
    ).rows[0];
    if (!req) throw new StateError("予約リクエストが見つかりません");
    if (req.status === "confirmed") {
      throw new StateError("確定済みのリクエストは、予約詳細の画面から変更・キャンセルしてください");
    }
    if (req.status === "cancelled" && p.status !== "cancelled") {
      throw new StateError("キャンセル済みのリクエストは元に戻せません");
    }
    await tx.query("UPDATE reservation_requests SET status = $1, updated_at = now() WHERE id = $2", [p.status, req.id]);
    await audit(tx, p.actor, "request.status", "request", req.id, { from: req.status, to: p.status });
  });
}

/** 管理者が直接予約を登録（電話・来店時の予約など） */
export async function createBooking(
  db: Db,
  p: {
    startsAt: Date;
    durationMinutes: number;
    customerName: string;
    phone: string | null;
    menuName: string;
    note: string | null;
    salonboardChecked: boolean;
    actor: string;
  },
): Promise<string> {
  assertDuration(p.durationMinutes);
  if (!p.customerName.trim()) throw new StateError("お名前を入力してください");
  if (!p.salonboardChecked) throw new StateError("サロンボードで同じ時間が空いているか確認してください");
  return mapConflict(() =>
    db.transaction(async (tx) => {
      const r = await tx.query<{ id: string }>(
        `INSERT INTO schedule_slots (kind, status, starts_at, ends_at, customer_name, phone, menu_name, note, salonboard_checked)
         VALUES ('booking', 'confirmed', $1, $2, $3, $4, $5, $6, true) RETURNING id`,
        [p.startsAt, addMinutes(p.startsAt, p.durationMinutes), p.customerName.trim(), p.phone, p.menuName, p.note],
      );
      await audit(tx, p.actor, "booking.create", "slot", r.rows[0].id, {
        startsAt: p.startsAt.toISOString(),
        durationMinutes: p.durationMinutes,
      });
      return r.rows[0].id;
    }),
  );
}

/** 受付停止枠（休憩・私用など）を登録 */
export async function createBlock(
  db: Db,
  p: { startsAt: Date; endsAt: Date; reason: string; actor: string },
): Promise<string> {
  if (p.endsAt.getTime() <= p.startsAt.getTime()) throw new StateError("終了時刻は開始時刻より後にしてください");
  return mapConflict(() =>
    db.transaction(async (tx) => {
      const r = await tx.query<{ id: string }>(
        `INSERT INTO schedule_slots (kind, status, starts_at, ends_at, block_reason)
         VALUES ('block', 'confirmed', $1, $2, $3) RETURNING id`,
        [p.startsAt, p.endsAt, p.reason.trim() || "受付停止"],
      );
      await audit(tx, p.actor, "block.create", "slot", r.rows[0].id, {
        startsAt: p.startsAt.toISOString(),
        endsAt: p.endsAt.toISOString(),
      });
      return r.rows[0].id;
    }),
  );
}

/** 予約の日時変更（管理者のみ）。重なりはDBで判定。 */
export async function rescheduleBooking(
  db: Db,
  p: { slotId: string; startsAt: Date; durationMinutes: number; salonboardChecked: boolean; actor: string },
): Promise<void> {
  assertDuration(p.durationMinutes);
  if (!p.salonboardChecked) throw new StateError("サロンボードで変更後の時間が空いているか確認してください");
  await mapConflict(() =>
    db.transaction(async (tx) => {
      const s = (await tx.query<SlotRow>("SELECT * FROM schedule_slots WHERE id = $1 FOR UPDATE", [p.slotId])).rows[0];
      if (!s || s.kind !== "booking") throw new StateError("予約が見つかりません");
      if (s.status !== "confirmed") throw new StateError(`「${SLOT_STATUS_LABEL[s.status]}」の予約は変更できません`);
      await tx.query(
        `UPDATE schedule_slots SET starts_at = $1, ends_at = $2, salonboard_checked = true,
           salonboard_registered = false, updated_at = now() WHERE id = $3`,
        [p.startsAt, addMinutes(p.startsAt, p.durationMinutes), s.id],
      );
      await audit(tx, p.actor, "booking.reschedule", "slot", s.id, {
        from: s.starts_at.toISOString(),
        to: p.startsAt.toISOString(),
        durationMinutes: p.durationMinutes,
      });
    }),
  );
}

/** 予約・受付停止枠の状態変更（来店済み／キャンセル） */
export async function setSlotStatus(
  db: Db,
  p: { slotId: string; status: "visited" | "cancelled"; actor: string },
): Promise<void> {
  await db.transaction(async (tx) => {
    const s = (await tx.query<SlotRow>("SELECT * FROM schedule_slots WHERE id = $1 FOR UPDATE", [p.slotId])).rows[0];
    if (!s) throw new StateError("予約が見つかりません");
    if (s.status === "cancelled") throw new StateError("すでにキャンセル済みです");
    if (p.status === "visited" && s.kind !== "booking") throw new StateError("受付停止枠は来店済みにできません");
    await tx.query("UPDATE schedule_slots SET status = $1, updated_at = now() WHERE id = $2", [p.status, s.id]);
    if (p.status === "cancelled" && s.request_id) {
      await tx.query("UPDATE reservation_requests SET status = 'cancelled', updated_at = now() WHERE id = $1", [
        s.request_id,
      ]);
    }
    await audit(tx, p.actor, `${s.kind}.status`, "slot", s.id, { from: s.status, to: p.status });
  });
}

export async function setSalonboardRegistered(db: Db, p: { slotId: string; value: boolean; actor: string }) {
  await db.transaction(async (tx) => {
    const r = await tx.query("UPDATE schedule_slots SET salonboard_registered = $1, updated_at = now() WHERE id = $2 AND kind = 'booking'", [
      p.value,
      p.slotId,
    ]);
    if (!r.affectedRows) throw new StateError("予約が見つかりません");
    await audit(tx, p.actor, "booking.salonboard", "slot", p.slotId, { registered: p.value });
  });
}

export interface AuditRow {
  id: number;
  at: Date;
  actor: string;
  action: string;
  target_type: string | null;
  target_id: string | null;
  detail: Record<string, unknown> | null;
}

export async function listAudit(db: Queryable, limit = 200): Promise<AuditRow[]> {
  return (await db.query<AuditRow>("SELECT * FROM audit_logs ORDER BY at DESC, id DESC LIMIT $1", [limit])).rows;
}
