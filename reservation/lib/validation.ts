import { z } from "zod";
import type { ReceptionSettings } from "@/lib/settings";
import {
  addDays,
  isValidDateStr,
  isValidTimeStr,
  jstToDate,
  timeToMinutes,
  todayJst,
  weekdayOf,
} from "@/lib/time";

// お客様の予約リクエストの入力チェック（画面側でもチェックするが、最終判断は必ずサーバーで行う）

/** 全角数字→半角、ハイフン・空白を除去 */
export function normalizePhone(raw: string): string {
  return raw
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[\s\-‐－―ー()（）]/g, "");
}

/** 制御文字を取り除き前後の空白を削る */
function clean(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
}

const optionalText = (max: number, label: string) =>
  z
    .string()
    .optional()
    .transform((v) => (v ? clean(v) : ""))
    .refine((v) => v.length <= max, `${label}は${max}文字以内で入力してください`);

const wishSchema = z.object({ date: z.string(), time: z.string() });

export const requestInputSchema = z.object({
  idempotencyKey: z.uuid({ message: "送信情報が正しくありません。画面を再読み込みしてください" }),
  menuId: z.number({ message: "メニューを選んでください" }).int().positive("メニューを選んでください"),
  wishes: z.array(wishSchema).min(1, "第1希望を選んでください").max(3),
  name: z
    .string({ message: "お名前を入力してください" })
    .transform(clean)
    .refine((v) => v.length >= 1, "お名前を入力してください")
    .refine((v) => v.length <= 50, "お名前は50文字以内で入力してください"),
  kana: optionalText(50, "フリガナ"),
  phone: z
    .string({ message: "電話番号を入力してください" })
    .transform(normalizePhone)
    .refine((v) => /^0\d{9,10}$/.test(v), "電話番号を正しく入力してください（例: 090-1234-5678）"),
  lineName: optionalText(50, "LINEの表示名"),
  visitType: z.enum(["first", "repeat"], { message: "ご来店が初めてかどうかを選んでください" }),
  message: optionalText(500, "ご相談内容"),
  agree: z.literal(true, { message: "個人情報の取り扱いに同意してください" }),
  website: z.string().optional(), // ロボット対策のダミー欄（人には見えない）
  lineIdToken: z.string().max(4096).optional(), // LINEアプリ内（LIFF）で開いた場合のみ。サーバーでLINEに確認する
});

export type RequestInput = z.input<typeof requestInputSchema>;

export interface MenuForValidation {
  id: number;
  name: string;
  price_yen: number | null;
  duration_minutes: number | null;
}

export interface ValidRequest {
  idempotencyKey: string;
  menu: MenuForValidation;
  wishes: Date[];
  name: string;
  kana: string;
  phone: string;
  lineName: string;
  visitType: "first" | "repeat";
  message: string;
  isBot: boolean;
  lineIdToken?: string;
}

export type ValidationResult = { ok: true; value: ValidRequest } | { ok: false; errors: Record<string, string> };

/** メニューの所要時間が未設定のときに、受付時間内に収まるかの判定に使う最低時間（カット＝30分） */
export const MIN_DURATION_FOR_CHECK = 30;

/** 1つの希望日時のチェック。問題なければ null、あればエラーメッセージ */
export function checkWish(
  date: string,
  time: string,
  durationMinutes: number,
  reception: ReceptionSettings,
  now: Date,
): string | null {
  if (!isValidDateStr(date) || !isValidTimeStr(time)) return "日付と時刻を選んでください";
  const minutes = timeToMinutes(time);
  if (minutes % reception.slotMinutes !== 0) return `時刻は${reception.slotMinutes}分単位で選んでください`;
  const start = jstToDate(date, time);
  if (start.getTime() <= now.getTime()) return "過去の日時は選べません";
  if (date > addDays(todayJst(now), reception.maxDaysAhead)) {
    return `${reception.maxDaysAhead}日先までの日付を選んでください`;
  }
  if (reception.closedWeekdays.includes(weekdayOf(date))) return "お休みの曜日です";
  if (minutes < timeToMinutes(reception.open) || minutes + durationMinutes > timeToMinutes(reception.close)) {
    return "受付時間外です";
  }
  return null;
}

export function validateRequest(
  raw: unknown,
  ctx: { now: Date; reception: ReceptionSettings | null; menus: MenuForValidation[] },
): ValidationResult {
  const errors: Record<string, string> = {};
  if (!ctx.reception) {
    return { ok: false, errors: { form: "現在、オンラインでの予約リクエストを受け付けていません" } };
  }
  const parsed = requestInputSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      if (!errors[key]) errors[key] = issue.message;
    }
    return { ok: false, errors };
  }
  const v = parsed.data;
  const menu = ctx.menus.find((m) => m.id === v.menuId);
  if (!menu) return { ok: false, errors: { menuId: "メニューを選び直してください" } };

  const duration = menu.duration_minutes ?? MIN_DURATION_FOR_CHECK;
  const seen = new Set<string>();
  const wishes: Date[] = [];
  v.wishes.forEach((w, i) => {
    const key = `wish${i + 1}`;
    const err = checkWish(w.date, w.time, duration, ctx.reception!, ctx.now);
    if (err) {
      errors[key] = err;
      return;
    }
    const k = `${w.date} ${w.time}`;
    if (seen.has(k)) {
      errors[key] = "同じ日時が他の希望と重複しています";
      return;
    }
    seen.add(k);
    wishes.push(jstToDate(w.date, w.time));
  });
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      idempotencyKey: v.idempotencyKey,
      menu,
      wishes,
      name: v.name,
      kana: v.kana,
      phone: v.phone,
      lineName: v.lineName,
      visitType: v.visitType,
      message: v.message,
      isBot: Boolean(v.website && v.website.length > 0),
      lineIdToken: v.lineIdToken || undefined,
    },
  };
}
