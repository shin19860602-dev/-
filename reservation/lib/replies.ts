import { formatJst, formatJstRange } from "@/lib/time";

// LINEで送る返信文の下書き。
// 現在はLINE公式APIに未接続のため、自動送信はしない。管理者がコピーして公式LINEから送る。

export const SALON_NAME = "hair salon ちゅら：re（ちゅらり）";

export function receivedMessage(p: { name: string; code: string; wishes: Date[]; menuName: string }): string {
  return [
    `${p.name} 様`,
    "",
    `${SALON_NAME}です。`,
    "ご予約リクエストをありがとうございます。",
    "",
    `受付番号：${p.code}`,
    `メニュー：${p.menuName}`,
    ...p.wishes.map((w, i) => `第${i + 1}希望：${formatJst(w)}`),
    "",
    "※まだご予約は確定していません。",
    "空き状況を確認のうえ、こちらから改めてご連絡いたします。",
  ].join("\n");
}

export function confirmedMessage(p: { name: string; start: Date; end: Date; menuName: string }): string {
  return [
    `${p.name} 様`,
    "",
    `${SALON_NAME}です。`,
    "下記の日時でご予約が確定しました。",
    "",
    `日時：${formatJstRange(p.start, p.end)}`,
    `メニュー：${p.menuName}`,
    "",
    "ご来店をお待ちしております。",
    "ご変更・キャンセルの際は、このLINEでご連絡ください。",
  ].join("\n");
}

export function unavailableMessage(p: { name: string }): string {
  return [
    `${p.name} 様`,
    "",
    `${SALON_NAME}です。`,
    "ご予約リクエストをありがとうございます。",
    "申し訳ございませんが、ご希望の日時はすべて埋まっておりました。",
    "",
    "お手数ですが、別の日時を2〜3候補いただけますでしょうか。",
  ].join("\n");
}

export function changedMessage(p: { name: string; start: Date; end: Date; menuName: string }): string {
  return [
    `${p.name} 様`,
    "",
    `${SALON_NAME}です。`,
    "ご予約の日時を下記に変更いたしました。",
    "",
    `日時：${formatJstRange(p.start, p.end)}`,
    `メニュー：${p.menuName}`,
    "",
    "ご来店をお待ちしております。",
  ].join("\n");
}

export function cancelledMessage(p: { name: string; start: Date }): string {
  return [
    `${p.name} 様`,
    "",
    `${SALON_NAME}です。`,
    `${formatJst(p.start)} のご予約をキャンセルいたしました。`,
    "またのご来店をお待ちしております。",
  ].join("\n");
}
