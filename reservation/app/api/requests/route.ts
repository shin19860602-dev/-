import { getDb } from "@/lib/db";
import { lineConfig, verifyLineIdToken } from "@/lib/line";
import { createRequest, hashIp, RateLimitError } from "@/lib/reservations";
import { getReception, listMenus } from "@/lib/settings";
import { validateRequest } from "@/lib/validation";

// お客様からの予約リクエストを受け付けるAPI（POSTのみ）。
// 返すのは受付番号だけで、予約一覧や他人の情報は返さない。

const MAX_BODY_BYTES = 10_000;

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  // 他のサイトからの送信を拒否
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (origin && host && new URL(origin).host !== host) {
    return json({ errors: { form: "このページからは送信できません" } }, 403);
  }
  if (!req.headers.get("content-type")?.includes("application/json")) {
    return json({ errors: { form: "送信形式が正しくありません" } }, 415);
  }
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) return json({ errors: { form: "入力内容が長すぎます" } }, 413);

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return json({ errors: { form: "送信内容を読み取れませんでした" } }, 400);
  }

  try {
    const db = await getDb();
    const [reception, menus] = await Promise.all([getReception(db), listMenus(db, { publishedOnly: true })]);
    const result = validateRequest(raw, { now: new Date(), reception, menus });
    if (!result.ok) return json({ errors: result.errors }, 400);

    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
    // LINEアプリ内から送信された場合だけ、LINEのユーザーIDを確認して保存（確認できなくても受付は続ける）
    const lineUserId = result.value.lineIdToken ? await verifyLineIdToken(result.value.lineIdToken, lineConfig()) : null;
    const { publicCode } = await createRequest(db, result.value, { ipHash: hashIp(ip), lineUserId });
    return json({ publicCode });
  } catch (e) {
    if (e instanceof RateLimitError) return json({ errors: { form: e.message } }, 429);
    // 個人情報をログに残さないよう、エラーの種類だけ記録する
    console.error("[requests] 保存エラー:", e instanceof Error ? e.name : "unknown");
    return json({ errors: { form: "送信できませんでした。時間をおいてお試しください" } }, 500);
  }
}
