import { redirect } from "next/navigation";

// トップページはお客様向け予約ページへ移動する（LINEのリッチメニューには /reserve を設定する想定）
export default function Home() {
  redirect("/reserve");
}
