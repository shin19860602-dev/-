import crypto from "node:crypto";
import type { Db, Queryable } from "@/lib/db";
import { audit, type SlotRow } from "@/lib/reservations";
import { cancelledMessage, changedMessage, confirmedMessage } from "@/lib/replies";

// LINE公式アカウント（Messaging API）との連携。
// ・既定では「送信オフ」。LINE_SEND_ENABLED=true と、チャネルアクセストークンを設定した時だけ送信できる。
// ・自動送信はしない。管理者が画面のボタンを押した時だけ、1通ずつ送る。
// ・確定・変更のお知らせは「サロンボードに登録した」を記録してからでないと送れない。
// ・プッシュ送信は無料プランの月間通数（現時点の公式案内では200通）を消費する。

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;
export type LineNoticeKind = "confirmed" | "changed" | "cancelled";

export const LINE_KIND_LABEL: Record<LineNoticeKind, string> = {
  confirmed: "予約確定のお知らせ",
  changed: "日時変更のお知らせ",
  cancelled: "キャンセルのお知らせ",
};

export class LineSendError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LineSendError";
  }
}

export interface LineConfig {
  sendEnabled: boolean;
  accessToken: string | null;
  loginChannelId: string | null; // LIFF（LINEログイン）チャネルのID。IDトークンの確認に使う
  liffId: string | null;
}

export function lineConfig(env: NodeJS.ProcessEnv = process.env): LineConfig {
  return {
    sendEnabled: env.LINE_SEND_ENABLED === "true",
    accessToken: env.LINE_CHANNEL_ACCESS_TOKEN || null,
    loginChannelId: env.LINE_LOGIN_CHANNEL_ID || null,
    liffId: env.LINE_LIFF_ID || null,
  };
}

export function canSend(cfg: LineConfig): boolean {
  return cfg.sendEnabled && !!cfg.accessToken;
}

/**
 * LIFFで取得したIDトークンをLINEのサーバーで確認し、ユーザーIDを返す。
 * 確認できない場合は null（予約リクエスト自体は受け付ける）。
 */
export async function verifyLineIdToken(
  idToken: string,
  cfg: LineConfig,
  fetchFn: FetchLike = fetch,
): Promise<string | null> {
  if (!cfg.loginChannelId || !idToken || idToken.length > 4096) return null;
  try {
    const res = await fetchFn("https://api.line.me/oauth2/v2.1/verify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ id_token: idToken, client_id: cfg.loginChannelId }).toString(),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { sub?: unknown };
    return typeof data.sub === "string" && /^U[0-9a-f]{32}$/.test(data.sub) ? data.sub : null;
  } catch {
    return null;
  }
}

export function noticeText(kind: LineNoticeKind, s: SlotRow): string {
  const name = s.customer_name ?? "";
  const menuName = s.menu_name ?? "";
  if (kind === "confirmed") return confirmedMessage({ name, start: s.starts_at, end: s.ends_at, menuName });
  if (kind === "changed") return changedMessage({ name, start: s.starts_at, end: s.ends_at, menuName });
  return cancelledMessage({ name, start: s.starts_at });
}

function dedupeKey(kind: LineNoticeKind, s: SlotRow): string {
  // 変更のお知らせは「変更後の日時」ごとに1回
  return `${s.id}:${kind}:${s.starts_at.toISOString()}:${s.ends_at.toISOString()}`;
}

export interface NoticeRow {
  kind: LineNoticeKind;
  status: "sending" | "sent" | "failed";
  dedupe_key: string;
  sent_at: Date | null;
  created_at: Date;
}

export async function listNotices(db: Queryable, slotId: string): Promise<NoticeRow[]> {
  return (
    await db.query<NoticeRow>(
      "SELECT kind, status, dedupe_key, sent_at, created_at FROM line_notifications WHERE slot_id = $1 ORDER BY created_at",
      [slotId],
    )
  ).rows;
}

export function alreadySent(notices: NoticeRow[], kind: LineNoticeKind, s: SlotRow): boolean {
  return notices.some((n) => n.dedupe_key === dedupeKey(kind, s) && n.status === "sent");
}

/** 送信できない理由（送れる場合は null） */
export function sendBlockReason(kind: LineNoticeKind, s: SlotRow, cfg: LineConfig): string | null {
  if (!canSend(cfg)) return "LINE送信はオフになっています（未接続）";
  if (s.kind !== "booking") return "予約ではありません";
  if (!s.line_user_id) return "このお客様のLINE IDが分からないため、返信文をコピーして手動で送ってください";
  if (kind === "cancelled" && s.status !== "cancelled") return "キャンセル済みの予約ではありません";
  if (kind !== "cancelled" && s.status !== "confirmed") return "確定中の予約ではありません";
  if (kind !== "cancelled" && !s.salonboard_registered) return "先にサロンボードへ登録し「サロンボードに登録した」を記録してください";
  return null;
}

/** 管理者の操作で、お客様にLINEのお知らせを1通送る */
export async function sendLineNotice(
  db: Db,
  p: { slotId: string; kind: LineNoticeKind; actor: string },
  cfg: LineConfig = lineConfig(),
  fetchFn: FetchLike = fetch,
): Promise<void> {
  const s = (await db.query<SlotRow>("SELECT * FROM schedule_slots WHERE id = $1", [p.slotId])).rows[0];
  if (!s) throw new LineSendError("予約が見つかりません");
  const reason = sendBlockReason(p.kind, s, cfg);
  if (reason) throw new LineSendError(reason);

  const key = dedupeKey(p.kind, s);
  // 送信記録を先に作る（同時に2回押されても、片方は記録の重複で止まる）
  const row = await db.transaction(async (tx) => {
    const cur = (
      await tx.query<{ id: number; status: string; retry_key: string }>(
        "SELECT id, status, retry_key FROM line_notifications WHERE dedupe_key = $1 FOR UPDATE",
        [key],
      )
    ).rows[0];
    if (cur?.status === "sent") throw new LineSendError("このお知らせはすでに送信済みです");
    if (cur) {
      await tx.query("UPDATE line_notifications SET status = 'sending', actor = $1 WHERE id = $2", [p.actor, cur.id]);
      return { id: cur.id, retryKey: cur.retry_key };
    }
    const retryKey = crypto.randomUUID();
    const r = await tx.query<{ id: number }>(
      `INSERT INTO line_notifications (slot_id, kind, dedupe_key, retry_key, status, actor)
       VALUES ($1, $2, $3, $4, 'sending', $5) RETURNING id`,
      [s.id, p.kind, key, retryKey, p.actor],
    );
    return { id: r.rows[0].id, retryKey };
  });

  let errorCode: string | null = null;
  try {
    const res = await fetchFn("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.accessToken}`,
        // 同じキーでの再送はLINE側で1回だけ配信される（通信エラー後の再試行対策）
        "X-Line-Retry-Key": row.retryKey,
      },
      body: JSON.stringify({ to: s.line_user_id, messages: [{ type: "text", text: noticeText(p.kind, s) }] }),
    });
    // 409 = 同じ再送防止キーで送信済み → 送信できている
    if (!res.ok && res.status !== 409) errorCode = `http_${res.status}`;
  } catch {
    errorCode = "network";
  }

  if (errorCode) {
    await db.query("UPDATE line_notifications SET status = 'failed', error_code = $1 WHERE id = $2", [errorCode, row.id]);
    await audit(db, p.actor, "line.failed", "slot", s.id, { kind: p.kind, error: errorCode });
    throw new LineSendError(
      errorCode === "http_429"
        ? "LINEの送信上限（月間通数など）に達した可能性があります。手動で送ってください"
        : `LINEに送信できませんでした（${errorCode}）。時間をおいて再送するか、手動で送ってください`,
    );
  }
  await db.query("UPDATE line_notifications SET status = 'sent', sent_at = now(), error_code = NULL WHERE id = $1", [row.id]);
  await audit(db, p.actor, "line.sent", "slot", s.id, { kind: p.kind });
}
