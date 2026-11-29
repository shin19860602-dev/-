import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { openDb, type Db } from "@/lib/db";
import {
  confirmRequest,
  createBlock,
  createBooking,
  createRequest,
  findConflicts,
  listRequests,
  RateLimitError,
  rescheduleBooking,
  setRequestStatus,
  setSlotStatus,
  SlotConflictError,
  StateError,
} from "@/lib/reservations";
import { saveReception, type ReceptionSettings } from "@/lib/settings";
import { validateRequest, type MenuForValidation } from "@/lib/validation";
import { jstToDate } from "@/lib/time";

// テストはすべてメモリ上の一時DBと架空の顧客情報で行う（実データ・本番DBには接続しない）

const NOW = jstToDate("2026-12-01", "09:00");
const reception: ReceptionSettings = {
  open: "10:00",
  close: "18:00",
  closedWeekdays: [],
  isConfirmed: false,
  maxDaysAhead: 60,
  slotMinutes: 30,
};
const cut: MenuForValidation = { id: 1, name: "カット", price_yen: null, duration_minutes: 30 };

let seq = 0;
function fakeInput(wishes: { date: string; time: string }[], extra: Record<string, unknown> = {}) {
  seq++;
  return {
    idempotencyKey: crypto.randomUUID(),
    menuId: 1,
    wishes,
    name: `テスト 花子${seq}`,
    phone: `090-0000-${String(1000 + seq).slice(-4)}`,
    visitType: "first",
    agree: true,
    ...extra,
  };
}

async function newDb(): Promise<Db> {
  const db = await openDb();
  await db.query("INSERT INTO menus (id, name, duration_minutes, is_published) VALUES (1, 'カット', 30, true)");
  await saveReception(db, reception);
  return db;
}

async function makeRequest(db: Db, wishes: { date: string; time: string }[], ip = "ip-test") {
  const v = validateRequest(fakeInput(wishes), { now: NOW, reception, menus: [cut] });
  assert.ok(v.ok, JSON.stringify(!v.ok && v.errors));
  const { publicCode } = await createRequest(db, v.value, { ipHash: ip, now: NOW });
  const rows = await listRequests(db);
  const row = rows.find((r) => r.public_code === publicCode);
  assert.ok(row);
  return row;
}

describe("予約の重複防止（DB）", () => {
  let db: Db;
  before(async () => {
    db = await newDb();
  });

  test("希望日時（リクエスト）は枠を占有しない：同じ希望の人が複数いても受け付ける", async () => {
    const a = await makeRequest(db, [{ date: "2026-12-02", time: "10:00" }], "ip-a");
    const b = await makeRequest(db, [{ date: "2026-12-02", time: "10:00" }], "ip-b");
    assert.notEqual(a.id, b.id);
    assert.equal((await findConflicts(db, jstToDate("2026-12-02", "10:00"), jstToDate("2026-12-02", "10:30"))).length, 0);

    // 1人目を確定 → 2人目は同じ時間で確定できない
    await confirmRequest(db, { requestId: a.id, startsAt: a.wish1_at, durationMinutes: 30, salonboardChecked: true, actor: "t" });
    await assert.rejects(
      confirmRequest(db, { requestId: b.id, startsAt: b.wish1_at, durationMinutes: 30, salonboardChecked: true, actor: "t" }),
      SlotConflictError,
    );
  });

  test("開始時刻が違っても、施術時間が重なれば確定できない（終了まで判定）", async () => {
    await createBooking(db, {
      startsAt: jstToDate("2026-12-03", "10:00"),
      durationMinutes: 90, // 10:00〜11:30
      customerName: "テスト 太郎",
      phone: null,
      menuName: "カラー（所要時間はテスト用の架空値）",
      note: null,
      salonboardChecked: true,
      actor: "t",
    });
    const r = await makeRequest(db, [{ date: "2026-12-03", time: "11:00" }], "ip-c");
    await assert.rejects(
      confirmRequest(db, { requestId: r.id, startsAt: r.wish1_at, durationMinutes: 30, salonboardChecked: true, actor: "t" }),
      SlotConflictError,
    );
    // 9:30開始で30分を超えて10:00にかかる場合も重なり
    await assert.rejects(
      createBooking(db, {
        startsAt: jstToDate("2026-12-03", "09:45"),
        durationMinutes: 30,
        customerName: "テスト 次郎",
        phone: null,
        menuName: "カット",
        note: null,
        salonboardChecked: true,
        actor: "t",
      }),
      SlotConflictError,
    );
  });

  test("ちょうど終了時刻からの予約は重ならない（10:00-10:30 の直後 10:30 は可）", async () => {
    await createBooking(db, { startsAt: jstToDate("2026-12-04", "10:00"), durationMinutes: 30, customerName: "テスト A", phone: null, menuName: "カット", note: null, salonboardChecked: true, actor: "t" });
    await createBooking(db, { startsAt: jstToDate("2026-12-04", "10:30"), durationMinutes: 30, customerName: "テスト B", phone: null, menuName: "カット", note: null, salonboardChecked: true, actor: "t" });
    await createBooking(db, { startsAt: jstToDate("2026-12-04", "09:30"), durationMinutes: 30, customerName: "テスト C", phone: null, menuName: "カット", note: null, salonboardChecked: true, actor: "t" });
  });

  test("受付停止枠とも重ならない／キャンセル済みの枠は空きとして扱う", async () => {
    const blockId = await createBlock(db, { startsAt: jstToDate("2026-12-05", "12:00"), endsAt: jstToDate("2026-12-05", "13:00"), reason: "休憩", actor: "t" });
    const booking = { startsAt: jstToDate("2026-12-05", "12:30"), durationMinutes: 30, customerName: "テスト D", phone: null, menuName: "カット", note: null, salonboardChecked: true, actor: "t" };
    await assert.rejects(createBooking(db, booking), SlotConflictError);
    await setSlotStatus(db, { slotId: blockId, status: "cancelled", actor: "t" });
    await createBooking(db, booking);
  });

  test("同時に2件の確定操作が来ても、片方だけ成功する", async () => {
    const a = await makeRequest(db, [{ date: "2026-12-06", time: "14:00" }], "ip-d");
    const b = await makeRequest(db, [{ date: "2026-12-06", time: "14:00" }], "ip-e");
    const results = await Promise.allSettled([
      confirmRequest(db, { requestId: a.id, startsAt: a.wish1_at, durationMinutes: 30, salonboardChecked: true, actor: "t" }),
      confirmRequest(db, { requestId: b.id, startsAt: b.wish1_at, durationMinutes: 30, salonboardChecked: true, actor: "t" }),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    assert.ok(rejected.reason instanceof SlotConflictError);
  });

  test("同じリクエストを2回確定できない", async () => {
    const r = await makeRequest(db, [{ date: "2026-12-07", time: "10:00" }], "ip-f");
    await confirmRequest(db, { requestId: r.id, startsAt: r.wish1_at, durationMinutes: 30, salonboardChecked: true, actor: "t" });
    await assert.rejects(
      confirmRequest(db, { requestId: r.id, startsAt: jstToDate("2026-12-07", "15:00"), durationMinutes: 30, salonboardChecked: true, actor: "t" }),
      StateError,
    );
  });

  test("サロンボード確認のチェックがないと確定できない", async () => {
    const r = await makeRequest(db, [{ date: "2026-12-08", time: "10:00" }], "ip-g");
    await assert.rejects(
      confirmRequest(db, { requestId: r.id, startsAt: r.wish1_at, durationMinutes: 30, salonboardChecked: false, actor: "t" }),
      StateError,
    );
  });

  test("日時変更でも重なりを防ぎ、自分自身とは重ならない扱いにする", async () => {
    const x = await createBooking(db, { startsAt: jstToDate("2026-12-09", "10:00"), durationMinutes: 30, customerName: "テスト E", phone: null, menuName: "カット", note: null, salonboardChecked: true, actor: "t" });
    await createBooking(db, { startsAt: jstToDate("2026-12-09", "11:00"), durationMinutes: 30, customerName: "テスト F", phone: null, menuName: "カット", note: null, salonboardChecked: true, actor: "t" });
    // 自分の枠と重なる時間への延長はOK
    await rescheduleBooking(db, { slotId: x, startsAt: jstToDate("2026-12-09", "10:00"), durationMinutes: 60, salonboardChecked: true, actor: "t" });
    await assert.rejects(
      rescheduleBooking(db, { slotId: x, startsAt: jstToDate("2026-12-09", "10:30"), durationMinutes: 60, salonboardChecked: true, actor: "t" }),
      SlotConflictError,
    );
  });

  test("確定予約をキャンセルすると、元のリクエストもキャンセルになり枠が空く", async () => {
    const r = await makeRequest(db, [{ date: "2026-12-10", time: "10:00" }], "ip-h");
    const slotId = await confirmRequest(db, { requestId: r.id, startsAt: r.wish1_at, durationMinutes: 30, salonboardChecked: true, actor: "t" });
    await setSlotStatus(db, { slotId, status: "cancelled", actor: "t" });
    const req = (await db.query<{ status: string }>("SELECT status FROM reservation_requests WHERE id = $1", [r.id])).rows[0];
    assert.equal(req.status, "cancelled");
    assert.equal((await findConflicts(db, r.wish1_at, jstToDate("2026-12-10", "10:30"))).length, 0);
    await assert.rejects(setRequestStatus(db, { requestId: r.id, status: "reviewing", actor: "t" }), StateError);
  });

  test("操作履歴に氏名・電話番号を残さない", async () => {
    const logs = await db.query<{ detail: unknown }>("SELECT detail FROM audit_logs");
    const text = JSON.stringify(logs.rows);
    assert.ok(!text.includes("テスト"), "氏名がログに含まれている");
    assert.ok(!text.includes("090"), "電話番号がログに含まれている");
  });
});

describe("予約リクエストの受付", () => {
  test("同じ送信（二重送信）は1件だけ保存し、同じ受付番号を返す", async () => {
    const db = await newDb();
    const input = fakeInput([{ date: "2026-12-02", time: "10:00" }]);
    const v = validateRequest(input, { now: NOW, reception, menus: [cut] });
    assert.ok(v.ok);
    const [r1, r2] = await Promise.all([
      createRequest(db, v.value, { ipHash: "x", now: NOW }),
      createRequest(db, v.value, { ipHash: "x", now: NOW }),
    ]);
    assert.equal(r1.publicCode, r2.publicCode);
    assert.equal((await listRequests(db)).length, 1);
  });

  test("短時間の大量送信は止める", async () => {
    const db = await newDb();
    let blocked = false;
    for (let i = 0; i < 8; i++) {
      const v = validateRequest(fakeInput([{ date: "2026-12-02", time: "10:00" }]), { now: NOW, reception, menus: [cut] });
      assert.ok(v.ok);
      try {
        await createRequest(db, v.value, { ipHash: "same-ip", now: NOW });
      } catch (e) {
        assert.ok(e instanceof RateLimitError);
        blocked = true;
      }
    }
    assert.ok(blocked);
    assert.equal((await listRequests(db)).length, 5);
  });

  test("ロボット対策のダミー欄に入力があれば保存しない", async () => {
    const db = await newDb();
    const v = validateRequest(fakeInput([{ date: "2026-12-02", time: "10:00" }], { website: "http://spam" }), { now: NOW, reception, menus: [cut] });
    assert.ok(v.ok);
    const r = await createRequest(db, v.value, { ipHash: "bot", now: NOW });
    assert.match(r.publicCode, /^R-/);
    assert.equal((await listRequests(db)).length, 0);
  });

  test("日時は日本時間で保存・比較される", async () => {
    const db = await newDb();
    const r = await makeRequest(db, [{ date: "2026-12-02", time: "10:00" }]);
    assert.equal(r.wish1_at.toISOString(), "2026-12-02T01:00:00.000Z");
  });
});
