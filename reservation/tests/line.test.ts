import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type Db } from "@/lib/db";
import { createBooking, setSalonboardRegistered, setSlotStatus } from "@/lib/reservations";
import { LineSendError, lineConfig, sendLineNotice, verifyLineIdToken, type FetchLike, type LineConfig } from "@/lib/line";
import { jstToDate } from "@/lib/time";

// 実際のLINEには一切送らない。通信部分は偽物（fetchの代わり）で確認する。
const FAKE_USER = "U" + "0".repeat(31) + "1"; // 架空のLINEユーザーID
const ON: LineConfig = { sendEnabled: true, accessToken: "dummy-token-for-test", loginChannelId: "1234567890", liffId: "1234567890-abcdefgh" };

type Call = { url: string; init?: RequestInit };
function fakeFetch(statuses: number[], calls: Call[]): FetchLike {
  return async (url, init) => {
    calls.push({ url, init });
    const status = statuses.shift() ?? 200;
    return new Response(status === 200 ? "{}" : "{\"message\":\"error\"}", { status });
  };
}

async function booking(db: Db, opts: { line?: boolean; registered?: boolean } = {}) {
  const id = await createBooking(db, {
    startsAt: jstToDate("2026-12-10", "10:00"),
    durationMinutes: 30,
    customerName: "テスト 花子",
    phone: null,
    menuName: "カット",
    note: null,
    salonboardChecked: true,
    actor: "t",
  });
  if (opts.line !== false) await db.query("UPDATE schedule_slots SET line_user_id = $1 WHERE id = $2", [FAKE_USER, id]);
  if (opts.registered !== false) await setSalonboardRegistered(db, { slotId: id, value: true, actor: "t" });
  return id;
}

describe("LINE送信", () => {
  let db: Db;
  beforeEach(async () => {
    db = await openDb();
  });

  test("既定（環境変数なし）では送信オフで、通信もしない", async () => {
    const calls: Call[] = [];
    const id = await booking(db);
    const cfg = lineConfig({} as NodeJS.ProcessEnv);
    await assert.rejects(sendLineNotice(db, { slotId: id, kind: "confirmed", actor: "t" }, cfg, fakeFetch([], calls)), /オフ/);
    assert.equal(calls.length, 0);
  });

  test("サロンボード登録の記録がないと確定のお知らせは送れない", async () => {
    const calls: Call[] = [];
    const id = await booking(db, { registered: false });
    await assert.rejects(sendLineNotice(db, { slotId: id, kind: "confirmed", actor: "t" }, ON, fakeFetch([], calls)), /サロンボード/);
    assert.equal(calls.length, 0);
  });

  test("LINE IDが分からないお客様には送らない", async () => {
    const calls: Call[] = [];
    const id = await booking(db, { line: false });
    await assert.rejects(sendLineNotice(db, { slotId: id, kind: "confirmed", actor: "t" }, ON, fakeFetch([], calls)), LineSendError);
    assert.equal(calls.length, 0);
  });

  test("正しい宛先・本文・再送防止キーで1回だけ送り、2回目は送らない", async () => {
    const calls: Call[] = [];
    const id = await booking(db);
    await sendLineNotice(db, { slotId: id, kind: "confirmed", actor: "t" }, ON, fakeFetch([200], calls));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://api.line.me/v2/bot/message/push");
    const h = calls[0].init!.headers as Record<string, string>;
    assert.equal(h.Authorization, "Bearer dummy-token-for-test");
    assert.match(h["X-Line-Retry-Key"], /^[0-9a-f-]{36}$/);
    const body = JSON.parse(String(calls[0].init!.body));
    assert.equal(body.to, FAKE_USER);
    assert.match(body.messages[0].text, /ご予約が確定しました/);
    await assert.rejects(sendLineNotice(db, { slotId: id, kind: "confirmed", actor: "t" }, ON, fakeFetch([200], calls)), /送信済み/);
    assert.equal(calls.length, 1);
  });

  test("同時に2回押されても送信は1回", async () => {
    const calls: Call[] = [];
    const id = await booking(db);
    const f = fakeFetch([200, 200], calls);
    await Promise.allSettled([
      sendLineNotice(db, { slotId: id, kind: "confirmed", actor: "t" }, ON, f),
      sendLineNotice(db, { slotId: id, kind: "confirmed", actor: "t" }, ON, f),
    ]);
    // 2回目は「送信中」の記録を再利用するが、同じ再送防止キーなのでLINE側で1通になる
    const keys = new Set(calls.map((c) => (c.init!.headers as Record<string, string>)["X-Line-Retry-Key"]));
    assert.equal(keys.size, 1);
  });

  test("失敗したら記録し、再試行は同じ再送防止キーを使う", async () => {
    const calls: Call[] = [];
    const id = await booking(db);
    await assert.rejects(sendLineNotice(db, { slotId: id, kind: "confirmed", actor: "t" }, ON, fakeFetch([500], calls)), /送信できませんでした/);
    await sendLineNotice(db, { slotId: id, kind: "confirmed", actor: "t" }, ON, fakeFetch([200], calls));
    const k = calls.map((c) => (c.init!.headers as Record<string, string>)["X-Line-Retry-Key"]);
    assert.equal(k[0], k[1]);
  });

  test("キャンセルのお知らせはキャンセル済みの予約だけ", async () => {
    const calls: Call[] = [];
    const id = await booking(db);
    await assert.rejects(sendLineNotice(db, { slotId: id, kind: "cancelled", actor: "t" }, ON, fakeFetch([], calls)), /キャンセル済み/);
    await setSlotStatus(db, { slotId: id, status: "cancelled", actor: "t" });
    await sendLineNotice(db, { slotId: id, kind: "cancelled", actor: "t" }, ON, fakeFetch([200], calls));
    assert.match(JSON.parse(String(calls[0].init!.body)).messages[0].text, /キャンセル/);
  });

  test("送信記録・操作履歴に本文や氏名を残さない", async () => {
    const id = await booking(db);
    await sendLineNotice(db, { slotId: id, kind: "confirmed", actor: "t" }, ON, fakeFetch([200], []));
    const rows = JSON.stringify((await db.query("SELECT * FROM line_notifications")).rows) + JSON.stringify((await db.query("SELECT * FROM audit_logs")).rows);
    assert.ok(!rows.includes("テスト") && !rows.includes("確定しました"));
  });
});

describe("LINEのIDトークン確認（LIFF）", () => {
  test("LINEの確認APIにチャネルIDとトークンを送り、ユーザーIDを受け取る", async () => {
    const calls: Call[] = [];
    const f: FetchLike = async (url, init) => {
      calls.push({ url, init });
      return Response.json({ sub: FAKE_USER });
    };
    assert.equal(await verifyLineIdToken("fake.id.token", ON, f), FAKE_USER);
    assert.equal(calls[0].url, "https://api.line.me/oauth2/v2.1/verify");
    const body = new URLSearchParams(String(calls[0].init!.body));
    assert.equal(body.get("client_id"), "1234567890");
    assert.equal(body.get("id_token"), "fake.id.token");
  });

  test("確認に失敗・未設定・不正な値なら null（予約自体は受け付ける）", async () => {
    assert.equal(await verifyLineIdToken("x", ON, async () => new Response("{}", { status: 400 })), null);
    assert.equal(await verifyLineIdToken("x", ON, async () => Response.json({ sub: "not-a-user-id" })), null);
    assert.equal(await verifyLineIdToken("x", ON, async () => { throw new Error("network"); }), null);
    assert.equal(await verifyLineIdToken("x", { ...ON, loginChannelId: null }, async () => Response.json({ sub: FAKE_USER })), null);
  });
});
