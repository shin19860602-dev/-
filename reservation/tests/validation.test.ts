import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { validateRequest, normalizePhone } from "@/lib/validation";
import type { ReceptionSettings } from "@/lib/settings";
import { jstToDate, toJstParts, startOfWeekMonday, todayJst, formatJst } from "@/lib/time";

const NOW = jstToDate("2026-12-01", "09:00"); // 火曜
const reception: ReceptionSettings = {
  open: "10:00",
  close: "18:00",
  closedWeekdays: [1], // 月曜（テスト用の架空設定）
  isConfirmed: false,
  maxDaysAhead: 60,
  slotMinutes: 30,
};
const menus = [
  { id: 1, name: "カット", price_yen: null, duration_minutes: 30 },
  { id: 2, name: "所要時間未設定のメニュー", price_yen: null, duration_minutes: null },
];
const base = () => ({
  idempotencyKey: crypto.randomUUID(),
  menuId: 1,
  name: "テスト 花子",
  phone: "０９０-0000-0000",
  visitType: "repeat",
  agree: true,
});
const ctx = { now: NOW, reception, menus };

test("正しい入力は通り、電話番号は半角数字に整える", () => {
  const r = validateRequest(
    { ...base(), wishes: [{ date: "2026-12-02", time: "10:00" }, { date: "2026-12-02", time: "17:30" }] },
    ctx,
  );
  assert.ok(r.ok, JSON.stringify(!r.ok && r.errors));
  assert.equal(r.value.phone, "09000000000");
  assert.equal(r.value.wishes.length, 2);
  assert.equal(normalizePhone("090 1234-5678"), "09012345678");
});

test("同じ希望日時の重複は拒否", () => {
  const r = validateRequest({ ...base(), wishes: [{ date: "2026-12-02", time: "10:00" }, { date: "2026-12-02", time: "10:00" }] }, ctx);
  assert.ok(!r.ok);
  assert.match(r.errors.wish2, /重複/);
});

test("過去・刻み違い・受付時間外・休みの曜日・受付期間外を拒否", () => {
  const check = (date: string, time: string) => {
    const r = validateRequest({ ...base(), wishes: [{ date, time }] }, ctx);
    return r.ok ? null : r.errors.wish1;
  };
  assert.match(check("2026-11-30", "10:00")!, /過去/);
  assert.match(check("2026-12-02", "10:15")!, /30分単位/);
  assert.match(check("2026-12-02", "09:30")!, /受付時間外/);
  assert.match(check("2026-12-02", "18:00")!, /受付時間外/); // 18:00開始だと終了が18:30で上限超え
  assert.match(check("2026-12-07", "10:00")!, /お休み/); // 月曜
  assert.match(check("2027-03-01", "10:00")!, /60日先/);
  assert.match(check("2026-02-30", "10:00")!, /日付と時刻/);
});

test("必須項目の入力漏れを拒否", () => {
  const r = validateRequest({ idempotencyKey: crypto.randomUUID(), wishes: [] }, ctx);
  assert.ok(!r.ok);
  for (const k of ["menuId", "wishes", "name", "phone", "visitType", "agree"]) {
    assert.ok(r.errors[k], `${k} のエラーが出ていない`);
  }
});

test("受付時間が未設定なら受け付けない（推測の時間で受け付けない）", () => {
  const r = validateRequest({ ...base(), wishes: [{ date: "2026-12-02", time: "10:00" }] }, { ...ctx, reception: null });
  assert.ok(!r.ok);
  assert.ok(r.errors.form);
});

test("所要時間が未設定のメニューも、最低30分として受付時間内か判定する", () => {
  const r = validateRequest({ ...base(), menuId: 2, wishes: [{ date: "2026-12-02", time: "17:30" }] }, ctx);
  assert.ok(r.ok);
});

test("存在しないメニュー・長すぎる入力を拒否", () => {
  const r1 = validateRequest({ ...base(), menuId: 99, wishes: [{ date: "2026-12-02", time: "10:00" }] }, ctx);
  assert.ok(!r1.ok && r1.errors.menuId);
  const r2 = validateRequest({ ...base(), message: "あ".repeat(501), wishes: [{ date: "2026-12-02", time: "10:00" }] }, ctx);
  assert.ok(!r2.ok && r2.errors.message);
});

test("日本時間の変換（日付の境目）", () => {
  // 日本時間 0:30 は UTC では前日 15:30
  const d = jstToDate("2026-12-02", "00:30");
  assert.equal(d.toISOString(), "2026-12-01T15:30:00.000Z");
  assert.deepEqual(toJstParts(d).date, "2026-12-02");
  assert.equal(todayJst(new Date("2026-12-01T15:30:00Z")), "2026-12-02");
  assert.equal(startOfWeekMonday("2026-12-06"), "2026-11-30"); // 日曜→その週の月曜
  assert.equal(formatJst(d), "12月2日(水) 00:30");
});
