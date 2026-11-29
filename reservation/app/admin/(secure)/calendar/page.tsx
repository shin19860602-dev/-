import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listRequests, listSlotsBetween, requestWishes } from "@/lib/reservations";
import { getReception } from "@/lib/settings";
import {
  addDays,
  addMinutes,
  formatJstDate,
  isValidDateStr,
  jstDayRange,
  jstToDate,
  minutesToTime,
  startOfWeekMonday,
  timeToMinutes,
  todayJst,
  toJstParts,
  weekdayOf,
} from "@/lib/time";
import { Flash } from "../../Flash";

// オーナー1人分の予約カレンダー（日別／週別）
const PX_PER_MIN = 1.7;

type Ev = {
  key: string;
  href: string;
  cls: string;
  top: number;
  height: number;
  title: string;
  sub: string;
};

export default async function CalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const view = sp.view === "day" ? "day" : "week";
  const base = typeof sp.date === "string" && isValidDateStr(sp.date) ? sp.date : todayJst();
  const first = view === "week" ? startOfWeekMonday(base) : base;
  const days = Array.from({ length: view === "week" ? 7 : 1 }, (_, i) => addDays(first, i));
  const rangeFrom = jstToDate(days[0], "00:00");
  const rangeTo = jstToDate(addDays(days[days.length - 1], 1), "00:00");

  const db = await getDb();
  const [slots, openRequests, reception] = await Promise.all([
    listSlotsBetween(db, rangeFrom, rangeTo),
    listRequests(db, ["received", "reviewing"]),
    getReception(db),
  ]);

  // 表示する時間帯（受付時間＋予約がある時間を含める）
  let startMin = reception ? timeToMinutes(reception.open) : 9 * 60;
  let endMin = reception ? timeToMinutes(reception.close) : 20 * 60;
  for (const s of slots) {
    const a = toJstParts(s.starts_at);
    const b = toJstParts(s.ends_at);
    if (days.includes(a.date)) startMin = Math.min(startMin, a.minutesOfDay);
    if (days.includes(b.date)) endMin = Math.max(endMin, b.minutesOfDay || 24 * 60);
  }
  startMin = Math.max(0, Math.floor((startMin - 30) / 60) * 60);
  endMin = Math.min(24 * 60, Math.ceil((endMin + 30) / 60) * 60);
  const height = (endMin - startMin) * PX_PER_MIN;

  function place(dayStr: string, s: Date, e: Date) {
    const { start, end } = jstDayRange(dayStr);
    const a = Math.max(s.getTime(), start.getTime());
    const b = Math.min(e.getTime(), end.getTime());
    if (b <= a) return null;
    const am = (a - start.getTime()) / 60000;
    const bm = (b - start.getTime()) / 60000;
    const top = Math.max(0, (am - startMin) * PX_PER_MIN);
    const bottom = Math.min(height, (bm - startMin) * PX_PER_MIN);
    return { top, height: Math.max(18, bottom - top) };
  }

  const eventsByDay = new Map<string, Ev[]>();
  for (const d of days) {
    const evs: Ev[] = [];
    for (const s of slots) {
      const p = place(d, s.starts_at, s.ends_at);
      if (!p) continue;
      const time = `${toJstParts(s.starts_at).time}-${toJstParts(s.ends_at).time}`;
      if (s.kind === "block") {
        evs.push({ key: s.id, href: `/admin/blocks`, cls: "block", ...p, title: s.block_reason ?? "受付停止", sub: time });
      } else {
        evs.push({
          key: s.id,
          href: `/admin/bookings/${s.id}`,
          cls: s.status === "visited" ? "visited" : "booking",
          ...p,
          title: `${s.customer_name ?? ""} 様${s.salonboard_registered ? "" : " ⚠SB未登録"}`,
          sub: `${time} ${s.menu_name ?? ""}`,
        });
      }
    }
    for (const r of openRequests) {
      requestWishes(r).forEach((w, i) => {
        const p = place(d, w, addMinutes(w, r.menu_duration_minutes ?? 30));
        if (!p) return;
        evs.push({ key: `${r.id}-${i}`, href: `/admin/requests/${r.id}`, cls: "wish", ...p, title: `希望${i + 1}`, sub: `${r.customer_name} 様` });
      });
    }
    eventsByDay.set(d, evs);
  }

  const step = view === "week" ? 7 : 1;
  const today = todayJst();
  const hours: number[] = [];
  for (let m = startMin; m <= endMin; m += 60) hours.push(m);

  function closedBands(d: string) {
    if (!reception) return [];
    if (reception.closedWeekdays.includes(weekdayOf(d))) return [{ top: 0, height }];
    const bands = [];
    const o = (timeToMinutes(reception.open) - startMin) * PX_PER_MIN;
    const c = (timeToMinutes(reception.close) - startMin) * PX_PER_MIN;
    if (o > 0) bands.push({ top: 0, height: o });
    if (c < height) bands.push({ top: c, height: height - c });
    return bands;
  }

  return (
    <>
      <h1>予約カレンダー（オーナー）</h1>
      <Flash sp={sp} />
      <div className="row" style={{ marginBottom: 8 }}>
        <Link className="btn btn-small btn-ghost" href={`/admin/calendar?view=${view}&date=${addDays(first, -step)}`}>← 前へ</Link>
        <Link className="btn btn-small btn-ghost" href={`/admin/calendar?view=${view}&date=${today}`}>今日</Link>
        <Link className="btn btn-small btn-ghost" href={`/admin/calendar?view=${view}&date=${addDays(first, step)}`}>次へ →</Link>
        <b style={{ marginLeft: 8 }}>
          {view === "week" ? `${formatJstDate(days[0])} 〜 ${formatJstDate(days[6])}` : formatJstDate(days[0])}
        </b>
        <span className="spacer" />
        <nav className="tabs" style={{ margin: 0 }}>
          <Link href={`/admin/calendar?view=day&date=${base}`} className={view === "day" ? "active" : ""}>日</Link>
          <Link href={`/admin/calendar?view=week&date=${base}`} className={view === "week" ? "active" : ""}>週</Link>
        </nav>
      </div>
      <div className="cal-legend">
        <span className="lg-booking">確定予約</span>
        <span className="lg-visited">来店済み</span>
        <span className="lg-block">受付停止枠</span>
        <span className="lg-wish">希望日時（未確定・枠は占有しない）</span>
        <span>⚠SB未登録＝サロンボード未登録</span>
      </div>
      <div className="table-scroll">
        <div className="cal" style={{ gridTemplateColumns: `52px repeat(${days.length}, minmax(${view === "week" ? 84 : 240}px, 1fr))` }}>
          <div className="cal-head" style={{ borderLeft: "none" }} />
          {days.map((d) => (
            <div key={d} className={`cal-head ${d === today ? "today" : ""}`}>
              <Link href={`/admin/calendar?view=day&date=${d}`}>{formatJstDate(d)}</Link>
            </div>
          ))}
          <div className="cal-times" style={{ height }}>
            {hours.map((m) => (
              <span key={m} className="cal-time-label" style={{ top: (m - startMin) * PX_PER_MIN }}>
                {minutesToTime(m)}
              </span>
            ))}
          </div>
          {days.map((d) => (
            <div key={d} className="cal-col" style={{ height, backgroundSize: `100% ${60 * PX_PER_MIN}px` }}>
              {closedBands(d).map((b, i) => (
                <div key={i} className="cal-closed" style={{ top: b.top, height: b.height }} />
              ))}
              {(eventsByDay.get(d) ?? []).map((e) => (
                <Link key={e.key} href={e.href} className={`cal-ev ${e.cls}`} style={{ top: e.top, height: e.height }} title={`${e.title} ${e.sub}`}>
                  <b>{e.title}</b>
                  <br />
                  {e.sub}
                </Link>
              ))}
            </div>
          ))}
        </div>
      </div>
      <p className="small muted">斜線は受付時間外（設定の受付時間）です。予約をクリックすると詳細を開きます。</p>
    </>
  );
}
