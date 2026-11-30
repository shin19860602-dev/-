"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import {
  checkAdminCredentials,
  clientIpHash,
  getAdminSession,
  isLoginLocked,
  requireAdmin,
} from "@/lib/auth";
import {
  audit,
  confirmRequest,
  createBlock,
  createBooking,
  rescheduleBooking,
  setRequestStatus,
  setSalonboardRegistered,
  setSlotStatus,
  SlotConflictError,
  StateError,
} from "@/lib/reservations";
import { LineSendError, sendLineNotice, type LineNoticeKind } from "@/lib/line";
import { saveReception, type ReceptionSettings } from "@/lib/settings";
import { isValidDateStr, isValidTimeStr, jstToDate, timeToMinutes } from "@/lib/time";

// 管理者の操作。Server Actionは画面外から直接呼ばれる可能性があるため、
// すべての操作の最初で requireAdmin() により管理者かどうかを確認する。

function str(fd: FormData, k: string): string {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim() : "";
}

function back(path: string, key: "ok" | "error", msg: string): never {
  const sep = path.includes("?") ? "&" : "?";
  redirect(`${path}${sep}${key}=${encodeURIComponent(msg)}`);
}

function errorMessage(e: unknown): string {
  if (e instanceof SlotConflictError || e instanceof StateError || e instanceof LineSendError) return e.message;
  console.error("[admin] 操作エラー:", e instanceof Error ? e.name : "unknown");
  return "処理できませんでした。もう一度お試しください";
}

function parseJst(date: string, time: string): Date | null {
  if (!isValidDateStr(date) || !isValidTimeStr(time)) return null;
  return jstToDate(date, time);
}

function safeReturnPath(p: string, fallback: string): string {
  return p.startsWith("/admin") && !p.startsWith("//") ? p : fallback;
}

// ===== ログイン =====
export async function loginAction(fd: FormData) {
  const db = await getDb();
  const ipHash = await clientIpHash();
  if (await isLoginLocked(db, ipHash)) {
    back("/admin/login", "error", "ログインの失敗が続いたため、15分ほど時間をおいてください");
  }
  const ok = await checkAdminCredentials(str(fd, "loginId"), String(fd.get("password") ?? ""));
  await db.query("INSERT INTO admin_login_attempts (ip_hash, success) VALUES ($1, $2)", [ipHash, ok]);
  if (!ok) back("/admin/login", "error", "ログインIDまたはパスワードが違います");
  const session = await getAdminSession();
  if (!session) back("/admin/login", "error", "初期設定が完了していません");
  session.isAdmin = true;
  session.loginId = process.env.ADMIN_LOGIN_ID;
  await session.save();
  await audit(db, "admin", "admin.login", null, null);
  redirect("/admin/requests");
}

export async function logoutAction() {
  const session = await getAdminSession();
  session?.destroy();
  redirect("/admin/login");
}

// ===== 予約リクエスト =====
export async function confirmRequestAction(fd: FormData) {
  const admin = await requireAdmin();
  const requestId = str(fd, "requestId");
  const path = `/admin/requests/${requestId}`;
  let startsAt: Date | null = null;
  const startsAtIso = str(fd, "startsAt");
  if (startsAtIso) {
    const d = new Date(startsAtIso);
    startsAt = Number.isNaN(d.getTime()) ? null : d;
  } else {
    startsAt = parseJst(str(fd, "date"), str(fd, "time"));
  }
  if (!startsAt) back(path, "error", "日時を正しく入力してください");
  const durationMinutes = Number(str(fd, "durationMinutes"));
  let slotId = "";
  let err = "";
  try {
    slotId = await confirmRequest(await getDb(), {
      requestId,
      startsAt,
      durationMinutes,
      salonboardChecked: fd.get("salonboardChecked") === "on",
      actor: admin.loginId,
    });
  } catch (e) {
    err = errorMessage(e);
  }
  if (err) back(path, "error", err);
  revalidatePath("/admin", "layout");
  back(`/admin/bookings/${slotId}`, "ok", "予約を確定しました。サロンボードへの登録とお客様への連絡を行ってください");
}

export async function setRequestStatusAction(fd: FormData) {
  const admin = await requireAdmin();
  const requestId = str(fd, "requestId");
  const status = str(fd, "status");
  const path = `/admin/requests/${requestId}`;
  if (status !== "received" && status !== "reviewing" && status !== "cancelled") back(path, "error", "不正な操作です");
  let err = "";
  try {
    await setRequestStatus(await getDb(), { requestId, status, actor: admin.loginId });
  } catch (e) {
    err = errorMessage(e);
  }
  if (err) back(path, "error", err);
  revalidatePath("/admin", "layout");
  back(path, "ok", "状態を変更しました");
}

// ===== 予約（管理者が直接登録・変更・キャンセル） =====
export async function createBookingAction(fd: FormData) {
  const admin = await requireAdmin();
  const startsAt = parseJst(str(fd, "date"), str(fd, "time"));
  if (!startsAt) back("/admin/bookings/new", "error", "日時を正しく入力してください");
  let id = "";
  let err = "";
  try {
    id = await createBooking(await getDb(), {
      startsAt,
      durationMinutes: Number(str(fd, "durationMinutes")),
      customerName: str(fd, "customerName").slice(0, 50),
      phone: str(fd, "phone").slice(0, 20) || null,
      menuName: str(fd, "menuName").slice(0, 200) || "（未入力）",
      note: str(fd, "note").slice(0, 500) || null,
      salonboardChecked: fd.get("salonboardChecked") === "on",
      actor: admin.loginId,
    });
  } catch (e) {
    err = errorMessage(e);
  }
  if (err) back("/admin/bookings/new", "error", err);
  revalidatePath("/admin", "layout");
  back(`/admin/bookings/${id}`, "ok", "予約を登録しました");
}

export async function rescheduleAction(fd: FormData) {
  const admin = await requireAdmin();
  const slotId = str(fd, "slotId");
  const path = `/admin/bookings/${slotId}`;
  const startsAt = parseJst(str(fd, "date"), str(fd, "time"));
  if (!startsAt) back(path, "error", "日時を正しく入力してください");
  let err = "";
  try {
    await rescheduleBooking(await getDb(), {
      slotId,
      startsAt,
      durationMinutes: Number(str(fd, "durationMinutes")),
      salonboardChecked: fd.get("salonboardChecked") === "on",
      actor: admin.loginId,
    });
  } catch (e) {
    err = errorMessage(e);
  }
  if (err) back(path, "error", err);
  revalidatePath("/admin", "layout");
  back(path, "ok", "日時を変更しました。サロンボード側の変更とお客様への連絡を行ってください");
}

export async function setSlotStatusAction(fd: FormData) {
  const admin = await requireAdmin();
  const slotId = str(fd, "slotId");
  const status = str(fd, "status");
  const path = safeReturnPath(str(fd, "returnTo"), `/admin/bookings/${slotId}`);
  if (status !== "visited" && status !== "cancelled") back(path, "error", "不正な操作です");
  let err = "";
  try {
    await setSlotStatus(await getDb(), { slotId, status, actor: admin.loginId });
  } catch (e) {
    err = errorMessage(e);
  }
  if (err) back(path, "error", err);
  revalidatePath("/admin", "layout");
  back(path, "ok", status === "visited" ? "来店済みにしました" : "キャンセルしました");
}

export async function salonboardRegisteredAction(fd: FormData) {
  const admin = await requireAdmin();
  const slotId = str(fd, "slotId");
  const path = `/admin/bookings/${slotId}`;
  let err = "";
  try {
    await setSalonboardRegistered(await getDb(), { slotId, value: str(fd, "value") === "true", actor: admin.loginId });
  } catch (e) {
    err = errorMessage(e);
  }
  if (err) back(path, "error", err);
  revalidatePath("/admin", "layout");
  back(path, "ok", "サロンボード登録の記録を更新しました");
}

// ===== LINE送信（管理者がボタンを押した時だけ。既定はオフ） =====
export async function sendLineNoticeAction(fd: FormData) {
  const admin = await requireAdmin();
  const slotId = str(fd, "slotId");
  const kind = str(fd, "kind");
  const path = `/admin/bookings/${slotId}`;
  if (kind !== "confirmed" && kind !== "changed" && kind !== "cancelled") back(path, "error", "不正な操作です");
  let err = "";
  try {
    await sendLineNotice(await getDb(), { slotId, kind: kind as LineNoticeKind, actor: admin.loginId });
  } catch (e) {
    err = errorMessage(e);
  }
  if (err) back(path, "error", err);
  revalidatePath("/admin", "layout");
  back(path, "ok", "LINEでお知らせを送信しました");
}

// ===== 受付停止枠 =====
export async function createBlockAction(fd: FormData) {
  const admin = await requireAdmin();
  const date = str(fd, "date");
  const startsAt = parseJst(date, str(fd, "startTime"));
  const endsAt = parseJst(date, str(fd, "endTime"));
  if (!startsAt || !endsAt) back("/admin/blocks", "error", "日付と時刻を正しく入力してください");
  let err = "";
  try {
    await createBlock(await getDb(), { startsAt, endsAt, reason: str(fd, "reason").slice(0, 100), actor: admin.loginId });
  } catch (e) {
    err = errorMessage(e);
  }
  if (err) back("/admin/blocks", "error", err);
  revalidatePath("/admin", "layout");
  back("/admin/blocks", "ok", "受付停止枠を登録しました");
}

// ===== 設定 =====
export async function saveReceptionAction(fd: FormData) {
  const admin = await requireAdmin();
  const open = str(fd, "open");
  const close = str(fd, "close");
  const slotMinutes = Number(str(fd, "slotMinutes"));
  const maxDaysAhead = Number(str(fd, "maxDaysAhead"));
  if (!isValidTimeStr(open) || !isValidTimeStr(close) || timeToMinutes(close) <= timeToMinutes(open)) {
    back("/admin/settings", "error", "受付時間を正しく入力してください");
  }
  if (![15, 30, 60].includes(slotMinutes) || !Number.isInteger(maxDaysAhead) || maxDaysAhead < 1 || maxDaysAhead > 180) {
    back("/admin/settings", "error", "刻み・受付期間を正しく入力してください");
  }
  const closedWeekdays = fd
    .getAll("closedWeekdays")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
  const value: ReceptionSettings = {
    open,
    close,
    closedWeekdays,
    slotMinutes,
    maxDaysAhead,
    isConfirmed: fd.get("isConfirmed") === "on",
  };
  const db = await getDb();
  await saveReception(db, value);
  await audit(db, admin.loginId, "settings.reception", "settings", "reception", { ...value });
  revalidatePath("/", "layout");
  back("/admin/settings", "ok", "受付時間を保存しました");
}

function parseOptionalInt(v: string): number | null | "invalid" {
  if (v === "") return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : "invalid";
}

export async function saveMenuAction(fd: FormData) {
  const admin = await requireAdmin();
  const idRaw = str(fd, "id");
  const name = str(fd, "name").slice(0, 200);
  const price = parseOptionalInt(str(fd, "priceYen"));
  const duration = parseOptionalInt(str(fd, "durationMinutes"));
  const sortOrder = parseOptionalInt(str(fd, "sortOrder"));
  if (!name || price === "invalid" || duration === "invalid" || sortOrder === "invalid") {
    back("/admin/settings", "error", "メニューの入力内容を確認してください（数字は半角）");
  }
  if (duration !== null && (duration < 5 || duration > 600)) {
    back("/admin/settings", "error", "所要時間は5〜600分で入力してください");
  }
  const published = fd.get("isPublished") === "on";
  const db = await getDb();
  const params = [name, str(fd, "description").slice(0, 300) || null, price, duration, published, sortOrder ?? 0, str(fd, "adminNote").slice(0, 300) || null];
  if (idRaw) {
    const id = Number(idRaw);
    if (!Number.isInteger(id)) back("/admin/settings", "error", "不正な操作です");
    await db.query(
      `UPDATE menus SET name=$1, description=$2, price_yen=$3, duration_minutes=$4, is_published=$5, sort_order=$6, admin_note=$7, updated_at=now() WHERE id=$8`,
      [...params, id],
    );
    await audit(db, admin.loginId, "menu.update", "menu", String(id), { price, duration, published });
  } else {
    const r = await db.query<{ id: number }>(
      `INSERT INTO menus (name, description, price_yen, duration_minutes, is_published, sort_order, admin_note) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      params,
    );
    await audit(db, admin.loginId, "menu.create", "menu", String(r.rows[0].id), { price, duration, published });
  }
  revalidatePath("/", "layout");
  back("/admin/settings", "ok", "メニューを保存しました");
}
