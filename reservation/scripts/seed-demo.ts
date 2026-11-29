import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { defaultDataDir, openDb } from "@/lib/db";
import { confirmRequest, createBlock, createBooking, createRequest } from "@/lib/reservations";
import { saveReception } from "@/lib/settings";
import { addDays, jstToDate, todayJst } from "@/lib/time";

// ローカルデモ用の初期データを入れる。お客様情報はすべて架空。
// 使い方: npm run seed:demo          （空のDBに入れる）
//         npm run seed:demo -- --reset（今のDBフォルダを退避してから作り直す。削除はしない）
// ※開発サーバーを止めてから実行すること。

// 売上管理アプリのクーポン登録（prisma/import-coupons.ts）にある ちゅら：re の名称と料金。
// 最新かどうか・所要時間は未確認のため「非公開」で登録する（お客様画面には出ない）。
const CHURA_COUPONS: { name: string; price: number }[] = [
  { name: "手触りツヤ感UP☆髪質改善配合MSOカラー&カット&選べるSP・TR（再来・クーポン）", price: 9600 },
  { name: "【髪質改善カラーカット】悩んだらこちら！ワンカラーのお任せフルコース（再来・クーポン）", price: 10800 },
  { name: "手触りツヤ感UP☆髪質改善MSOカラー+選べるSP・TR（再来・クーポン）", price: 8200 },
  { name: "【髪質改善カラー】悩んだらこちら！ワンカラーのお任せフルコース（再来・クーポン）", price: 8800 },
  { name: "ツヤ感up☆髪質改善SK酸性縮毛矯正&カット&選べるSP&TR（再来・クーポン）", price: 16800 },
  { name: "もっと綺麗な艶と手触り☆酸性縮毛矯正＆MSOカラー+カット(選べるTR付)（再来・クーポン）", price: 21800 },
  { name: "艶と癖のおさまりも良くする！髪質改善☆WKストレート&カット（再来・クーポン）", price: 15500 },
  { name: "艶と癖のおさまりも良くする！髪質改善☆WKストレート&カット＆カラー（再来・クーポン）", price: 20800 },
  { name: "ふわッとウエーブスタイル☆カット+髪質改善配合パーマ（再来・クーポン）", price: 9800 },
  { name: "【髪質改善配合】悩んだらこちら☆カット+髪質改善配合デジタルパーマ（再来・クーポン）", price: 11800 },
  { name: "根元2cmまでのリタッチカラー（再来・クーポン）", price: 3800 },
  { name: "【髪質改善トリートメント】貴女の髪質に合わせた贅沢トリートメントコース（再来・クーポン）", price: 9900 },
  { name: "髪質改善配合MSOカラー&カット&選べるSP・TR（全員・クーポン）", price: 10500 },
  { name: "手触りツヤ感UP！髪質改善酸性縮毛矯正&カット&クイックトリートメント（全員・クーポン）", price: 18800 },
  { name: "艶と癖のおさまりも良くする！髪質改善☆WKストレート&カット（全員・クーポン）", price: 16500 },
  { name: "もっと綺麗な艶と手触り☆髪質改善縮毛矯正＆MSOカラー+カット(選べるTR付)（全員・クーポン）", price: 23500 },
  { name: "艶と癖のおさまりも良くする！髪質改善☆WKストレート&カット＆カラー（全員・クーポン）", price: 22800 },
  { name: "ボリュームダウンしてサラツヤ髪に☆髪質改善☆トリートメント＋カット（全員・クーポン）", price: 11500 },
  { name: "ふわッとウエーブスタイル☆カット+髪質改善配合パーマ（全員・クーポン）", price: 10300 },
];

async function main() {
  const dir = defaultDataDir();
  if (dir === ":memory:") throw new Error("RESERVATION_DATA_DIR が :memory: のため保存できません");
  const reset = process.argv.includes("--reset");
  if (fs.existsSync(dir) && fs.readdirSync(dir).length > 0) {
    if (!reset) {
      console.log("すでにデータがあります。作り直す場合は npm run seed:demo -- --reset を実行してください（今のデータは退避されます）。");
      return;
    }
    const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
    const moved = path.join(path.dirname(dir), `pgdata.old-${stamp}`);
    fs.renameSync(dir, moved);
    console.log(`今のデータを退避しました: ${moved}`);
  }

  const db = await openDb(dir);

  // 受付時間：実際の営業時間は未確認のため「仮設定」として入れる（管理画面に注意が表示される）
  await saveReception(db, {
    open: "10:00",
    close: "18:00",
    closedWeekdays: [],
    isConfirmed: false,
    maxDaysAhead: 60,
    slotMinutes: 30,
  });

  await db.query(
    `INSERT INTO menus (name, description, price_yen, duration_minutes, is_published, sort_order, admin_note)
     VALUES ('カット', NULL, NULL, 30, true, 1, '所要時間30分はオーナー指定。料金は未確認のため未設定')`,
  );
  let order = 10;
  for (const c of CHURA_COUPONS) {
    await db.query(
      `INSERT INTO menus (name, price_yen, duration_minutes, is_published, sort_order, admin_note)
       VALUES ($1, $2, NULL, false, $3, '売上管理アプリのクーポン登録より。料金が最新か・所要時間は未確認のため非公開')`,
      [c.name, c.price, order++],
    );
  }
  const cut = (await db.query<{ id: number; name: string; price_yen: number | null; duration_minutes: number | null }>(
    "SELECT id, name, price_yen, duration_minutes FROM menus WHERE name = 'カット'",
  )).rows[0];

  // 架空のお客様からのリクエスト（明日以降の日時）
  const t = todayJst();
  const fake = [
  { name: "テスト 花子", kana: "テスト ハナコ", phone: "09000000001", visitType: "first" as const, message: "肩くらいの長さにしたいです（架空のデモデータ）", wishes: [[1, "10:00"], [1, "14:00"], [2, "11:00"]] },
  { name: "サンプル 美咲", kana: "", phone: "09000000002", visitType: "repeat" as const, message: "", wishes: [[1, "10:00"], [3, "16:00"]] },
  { name: "架空 さくら", kana: "カクウ サクラ", phone: "09000000003", visitType: "repeat" as const, message: "前髪だけ少し短く（架空のデモデータ）", wishes: [[2, "13:00"], [2, "15:30"], [4, "10:30"]] },
  { name: "デモ 由美", kana: "", phone: "09000000004", visitType: "first" as const, message: "", wishes: [[3, "11:00"]] },
  ];
  const ids: string[] = [];
  for (const f of fake) {
    const { publicCode } = await createRequest(
      db,
      {
        idempotencyKey: crypto.randomUUID(),
        menu: cut,
        wishes: f.wishes.map(([d, time]) => jstToDate(addDays(t, d as number), time as string)),
        name: f.name,
        kana: f.kana,
        phone: f.phone,
        lineName: "",
        visitType: f.visitType,
        message: f.message,
        isBot: false,
      },
      { ipHash: `seed-${f.phone}` },
    );
    ids.push((await db.query<{ id: string }>("SELECT id FROM reservation_requests WHERE public_code = $1", [publicCode])).rows[0].id);
  }

  // 4人目のリクエストは確定済みにしておく（カレンダー表示の確認用）
  await confirmRequest(db, { requestId: ids[3], startsAt: jstToDate(addDays(t, 3), "11:00"), durationMinutes: 30, salonboardChecked: true, actor: "seed" });
  // 管理者が直接登録した予約（電話予約の想定・架空）と、休憩の受付停止枠
  await createBooking(db, { startsAt: jstToDate(addDays(t, 1), "14:00"), durationMinutes: 30, customerName: "電話 太郎", phone: "09000000005", menuName: "カット", note: "電話での予約（架空のデモデータ）", salonboardChecked: true, actor: "seed" });
  await createBlock(db, { startsAt: jstToDate(addDays(t, 2), "12:00"), endsAt: jstToDate(addDays(t, 2), "13:00"), reason: "休憩（デモ）", actor: "seed" });

  await db.close();
  console.log("デモデータを登録しました（すべて架空の情報です）。");
  console.log(`保存先: ${dir}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
