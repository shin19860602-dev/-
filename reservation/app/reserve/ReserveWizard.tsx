"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { PublicMenu } from "@/lib/settings";
import { addDays, formatJstDate, minutesToTime, timeToMinutes, todayJst, toJstParts, weekdayOf } from "@/lib/time";

type Reception = {
  open: string;
  close: string;
  closedWeekdays: number[];
  maxDaysAhead: number;
  slotMinutes: number;
};
type Wish = { date: string; time: string } | null;

const STEP_LABELS = ["メニュー", "希望日時", "お客様情報", "内容確認", "受付"];
const WISH_LABELS = ["第1希望", "第2希望", "第3希望"];

function newKey(): string {
  const c: Crypto = globalThis.crypto;
  if (typeof c.randomUUID === "function") return c.randomUUID();
  // httpのLAN環境など randomUUID が使えないブラウザ向け
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// LINEアプリ内で開いた時だけ使う LIFF SDK（LINE公式の配布元から読み込む）
type Liff = {
  init: (o: { liffId: string }) => Promise<void>;
  isInClient: () => boolean;
  isLoggedIn: () => boolean;
  getIDToken: () => string | null;
  getProfile: () => Promise<{ displayName: string }>;
};
const LIFF_SDK = "https://static.line-scdn.net/liff/edge/2/sdk.js";

function loadLiff(): Promise<Liff> {
  const w = window as unknown as { liff?: Liff };
  if (w.liff) return Promise.resolve(w.liff);
  return new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = LIFF_SDK;
    el.async = true;
    el.onload = () => (w.liff ? resolve(w.liff) : reject(new Error("liff")));
    el.onerror = () => reject(new Error("liff"));
    document.head.appendChild(el);
  });
}

function yen(n: number | null) {
  return n == null ? "料金は店頭でご案内" : `¥${n.toLocaleString("ja-JP")}`;
}
function duration(n: number | null) {
  return n == null ? "所要時間はご相談" : `約${n}分`;
}

export default function ReserveWizard({
  menus,
  reception,
  today,
  liffId,
}: {
  menus: PublicMenu[];
  reception: Reception;
  today: string;
  liffId?: string | null;
}) {
  const [step, setStep] = useState(0);
  const [menuId, setMenuId] = useState<number | null>(null);
  const [wishes, setWishes] = useState<Wish[]>([null, null, null]);
  const [activeWish, setActiveWish] = useState(0);
  const [dateByWish, setDateByWish] = useState<string[]>(["", "", ""]);
  const [info, setInfo] = useState({ name: "", kana: "", phone: "", lineName: "", visitType: "", message: "" });
  const [agree, setAgree] = useState(false);
  const [website, setWebsite] = useState(""); // ロボット対策（人には見えない欄）
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [publicCode, setPublicCode] = useState<string | null>(null);
  const keyRef = useRef<string>("");
  const sendingRef = useRef(false);
  const liffRef = useRef<Liff | null>(null);
  const [lineLinked, setLineLinked] = useState(false);

  // LINEアプリ内で開かれた場合だけ、LINEのお客様IDを予約に結び付ける（LINEでお知らせを送るため）
  useEffect(() => {
    if (!liffId) return;
    let cancelled = false;
    loadLiff()
      .then(async (liff) => {
        await liff.init({ liffId });
        if (cancelled || !liff.isInClient() || !liff.isLoggedIn()) return;
        liffRef.current = liff;
        setLineLinked(true);
        const profile = await liff.getProfile().catch(() => null);
        if (profile && !cancelled) setInfo((p) => (p.lineName ? p : { ...p, lineName: profile.displayName.slice(0, 50) }));
      })
      .catch(() => {
        /* LINE外のブラウザ等では何もしない（通常どおり受付） */
      });
    return () => {
      cancelled = true;
    };
  }, [liffId]);

  const menu = menus.find((m) => m.id === menuId) ?? null;
  const durationForCheck = menu?.durationMinutes ?? 30;

  // 選べる日付（受付期間内・お休みの曜日を除く）
  const dates = useMemo(() => {
    const list: string[] = [];
    for (let i = 0; i <= reception.maxDaysAhead; i++) {
      const d = addDays(today, i);
      if (!reception.closedWeekdays.includes(weekdayOf(d))) list.push(d);
    }
    return list;
  }, [today, reception]);

  function timesFor(date: string): string[] {
    if (!date) return [];
    const out: string[] = [];
    const nowParts = toJstParts(new Date());
    const isToday = date === todayJst();
    for (
      let m = timeToMinutes(reception.open);
      m + durationForCheck <= timeToMinutes(reception.close);
      m += reception.slotMinutes
    ) {
      if (isToday && m <= nowParts.minutesOfDay) continue;
      out.push(minutesToTime(m));
    }
    return out;
  }

  function setInfoField(k: keyof typeof info, v: string) {
    setInfo((p) => ({ ...p, [k]: v }));
    setErrors((e) => ({ ...e, [k]: "" }));
  }

  function chooseTime(i: number, date: string, time: string) {
    setWishes((prev) => {
      const next = [...prev];
      const cur = next[i];
      next[i] = cur && cur.date === date && cur.time === time ? null : { date, time };
      return next;
    });
    setErrors((e) => ({ ...e, [`wish${i + 1}`]: "", wishes: "" }));
  }

  function validateStep(s: number): boolean {
    const e: Record<string, string> = {};
    if (s === 0 && !menu) e.menuId = "メニューを選んでください";
    if (s === 1) {
      if (!wishes[0]) e.wish1 = "第1希望を選んでください";
      if (!wishes[1] && wishes[2]) e.wish2 = "第2希望から順に選んでください";
    }
    if (s === 2) {
      if (!info.name.trim()) e.name = "お名前を入力してください";
      const phone = info.phone.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[\s\-‐－―ー()（）]/g, "");
      if (!/^0\d{9,10}$/.test(phone)) e.phone = "電話番号を正しく入力してください（例: 090-1234-5678）";
      if (!info.visitType) e.visitType = "どちらかを選んでください";
      if (info.message.length > 500) e.message = "500文字以内で入力してください";
      if (!agree) e.agree = "同意が必要です";
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  function goNext() {
    if (!validateStep(step)) return;
    setStep((s) => s + 1);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function goBack() {
    setErrors({});
    setStep((s) => Math.max(0, s - 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function submit() {
    if (sendingRef.current || publicCode) return; // 二重送信の防止
    sendingRef.current = true;
    setSending(true);
    setErrors({});
    if (!keyRef.current) keyRef.current = newKey();
    try {
      const res = await fetch("/api/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: keyRef.current,
          menuId,
          wishes: wishes.filter(Boolean),
          ...info,
          visitType: info.visitType || undefined,
          agree,
          website,
          lineIdToken: liffRef.current?.getIDToken() ?? undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { publicCode?: string; errors?: Record<string, string> };
      if (res.ok && data.publicCode) {
        setPublicCode(data.publicCode);
        setStep(4);
        window.scrollTo({ top: 0 });
        return;
      }
      const errs = data.errors ?? { form: "送信できませんでした。時間をおいてお試しください" };
      setErrors(errs);
      // 日時の問題なら日時選択へ戻す
      if (Object.keys(errs).some((k) => k.startsWith("wish"))) setStep(1);
      else if (["name", "phone", "visitType", "message", "agree", "kana", "lineName"].some((k) => errs[k])) setStep(2);
      else if (errs.menuId) setStep(0);
    } catch {
      setErrors({ form: "通信できませんでした。電波の良い場所でもう一度お試しください" });
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  const filledWishes = wishes.filter((w): w is NonNullable<Wish> => !!w);

  return (
    <>
      <ol className="steps" aria-label="進み具合">
        {STEP_LABELS.map((l, i) => (
          <li key={l} className={i < step ? "done" : i === step ? "current" : ""}>
            <span className="dot">{i < step ? "✓" : i + 1}</span>
            {l}
          </li>
        ))}
      </ol>

      {errors.form && <div className="notice notice-danger" role="alert">{errors.form}</div>}

      {/* 1. メニュー選択 */}
      {step === 0 && (
        <section>
          <h2 className="c-title">メニューを選ぶ</h2>
          <p className="hint">料金・所要時間は目安です。髪の長さや状態により変わる場合があります。</p>
          {menus.map((m) => (
            <button
              type="button"
              key={m.id}
              className={`menu-item ${menuId === m.id ? "selected" : ""}`}
              onClick={() => {
                setMenuId(m.id);
                setErrors({});
              }}
              aria-pressed={menuId === m.id}
            >
              <div className="name">{m.name}</div>
              {m.description && <div className="small muted">{m.description}</div>}
              <div className="meta">
                <span className="price">{yen(m.priceYen)}</span>
                <span>⏱ {duration(m.durationMinutes)}</span>
              </div>
            </button>
          ))}
          {errors.menuId && <p className="field-error">{errors.menuId}</p>}
        </section>
      )}

      {/* 2. 希望日時 */}
      {step === 1 && (
        <section>
          <h2 className="c-title">ご希望の日時を選ぶ</h2>
          <p className="hint">第1希望は必須です。第2・第3希望もあると、ご案内しやすくなります。</p>
          <div className="notice notice-sun small">
            ここで選べる日時は「ご希望」です。空きを保証するものではありません。お店で確認してからご連絡します。
          </div>

          <div className="wish-tabs" role="tablist">
            {WISH_LABELS.map((l, i) => {
              const w = wishes[i];
              return (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeWish === i}
                  key={l}
                  className={`wish-tab ${activeWish === i ? "active" : ""} ${w ? "filled" : ""} ${errors[`wish${i + 1}`] ? "has-error" : ""}`}
                  onClick={() => setActiveWish(i)}
                >
                  <b>{l}</b>
                  {w ? (
                    <>
                      {formatJstDate(w.date)}
                      <br />
                      {w.time}
                    </>
                  ) : (
                    <span className="muted">{i === 0 ? "必須" : "任意"}</span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="card">
            <label htmlFor="wish-date">
              {WISH_LABELS[activeWish]}の日付
              {activeWish === 0 ? <span className="req">必須</span> : <span className="opt">任意</span>}
            </label>
            <select
              id="wish-date"
              value={dateByWish[activeWish] || wishes[activeWish]?.date || ""}
              onChange={(e) => {
                const v = e.target.value;
                setDateByWish((p) => p.map((d, i) => (i === activeWish ? v : d)));
              }}
            >
              <option value="">日付を選んでください</option>
              {dates.map((d) => (
                <option key={d} value={d}>
                  {formatJstDate(d)}
                  {d === today ? "（今日）" : ""}
                </option>
              ))}
            </select>

            {(() => {
              const date = dateByWish[activeWish] || wishes[activeWish]?.date || "";
              const times = timesFor(date);
              if (!date) return <p className="hint">日付を選ぶと、時間が表示されます。</p>;
              if (times.length === 0) return <p className="hint">この日は選べる時間がありません。別の日をお選びください。</p>;
              return (
                <>
                  <label>開始時間</label>
                  <div className="time-grid">
                    {times.map((t) => {
                      const usedBy = wishes.findIndex((w, i) => i !== activeWish && w?.date === date && w?.time === t);
                      const selected = wishes[activeWish]?.date === date && wishes[activeWish]?.time === t;
                      return (
                        <button
                          type="button"
                          key={t}
                          className={`time-chip ${selected ? "selected" : ""}`}
                          disabled={usedBy >= 0}
                          onClick={() => chooseTime(activeWish, date, t)}
                          aria-pressed={selected}
                        >
                          {t}
                          {usedBy >= 0 && <small>{WISH_LABELS[usedBy]}</small>}
                        </button>
                      );
                    })}
                  </div>
                </>
              );
            })()}
            {errors[`wish${activeWish + 1}`] && <p className="field-error">{errors[`wish${activeWish + 1}`]}</p>}
            {wishes[activeWish] && activeWish < 2 && (
              <button type="button" className="btn btn-ghost btn-small" style={{ marginTop: 12 }} onClick={() => setActiveWish(activeWish + 1)}>
                {WISH_LABELS[activeWish + 1]}を選ぶ →
              </button>
            )}
          </div>
          {[0, 1, 2].map((i) =>
            i !== activeWish && errors[`wish${i + 1}`] ? (
              <p key={i} className="field-error">
                {WISH_LABELS[i]}：{errors[`wish${i + 1}`]}
              </p>
            ) : null,
          )}
        </section>
      )}

      {/* 3. お客様情報 */}
      {step === 2 && (
        <section>
          <h2 className="c-title">お客様情報</h2>
          <div className="card">
            <label htmlFor="name">
              お名前<span className="req">必須</span>
            </label>
            <input id="name" type="text" autoComplete="name" maxLength={50} value={info.name} onChange={(e) => setInfoField("name", e.target.value)} />
            {errors.name && <p className="field-error">{errors.name}</p>}

            <label htmlFor="kana">
              フリガナ<span className="opt">任意</span>
            </label>
            <input id="kana" type="text" maxLength={50} value={info.kana} onChange={(e) => setInfoField("kana", e.target.value)} />

            <label htmlFor="phone">
              電話番号<span className="req">必須</span>
            </label>
            <input id="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} placeholder="090-1234-5678" value={info.phone} onChange={(e) => setInfoField("phone", e.target.value)} />
            <p className="hint">ご予約の確認でご連絡する場合があります。</p>
            {errors.phone && <p className="field-error">{errors.phone}</p>}

            <label htmlFor="lineName">
              LINEの表示名<span className="opt">任意</span>
            </label>
            <input id="lineName" type="text" maxLength={50} value={info.lineName} onChange={(e) => setInfoField("lineName", e.target.value)} />
            <p className="hint">LINEでのご連絡先を確認するために使います。</p>

            <label>
              ご来店は<span className="req">必須</span>
            </label>
            <div className="row">
              {[
                ["first", "はじめて"],
                ["repeat", "2回目以降"],
              ].map(([v, l]) => (
                <button
                  type="button"
                  key={v}
                  className={`btn btn-small ${info.visitType === v ? "btn-coral" : "btn-ghost"}`}
                  onClick={() => setInfoField("visitType", v)}
                  aria-pressed={info.visitType === v}
                >
                  {l}
                </button>
              ))}
            </div>
            {errors.visitType && <p className="field-error">{errors.visitType}</p>}

            <label htmlFor="message">
              ご相談・ご要望<span className="opt">任意</span>
            </label>
            <textarea id="message" rows={4} maxLength={500} placeholder="髪のお悩み、ご希望のスタイルなど" value={info.message} onChange={(e) => setInfoField("message", e.target.value)} />
            <p className="hint">{info.message.length}/500文字</p>
            {errors.message && <p className="field-error">{errors.message}</p>}

            <div className="hp" aria-hidden="true">
              <label htmlFor="website">website</label>
              <input id="website" type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
            </div>

            <label className="check-line" style={{ marginTop: 18 }}>
              <input type="checkbox" checked={agree} onChange={(e) => { setAgree(e.target.checked); setErrors((x) => ({ ...x, agree: "" })); }} />
              <span>入力した情報を、ご予約の確認・ご連絡のためだけに使うことに同意します。</span>
            </label>
            {errors.agree && <p className="field-error">{errors.agree}</p>}
          </div>
        </section>
      )}

      {/* 4. 内容確認 */}
      {step === 3 && menu && (
        <section className="summary">
          <h2 className="c-title">内容の確認</h2>
          <div className="card">
            <dl>
              <dt>メニュー</dt>
              <dd>
                {menu.name}
                <br />
                <span className="small muted">
                  {yen(menu.priceYen)} ／ {duration(menu.durationMinutes)}
                </span>
              </dd>
              {filledWishes.map((w, i) => (
                <div key={i}>
                  <dt>{WISH_LABELS[i]}</dt>
                  <dd>
                    {formatJstDate(w.date)} {w.time}〜
                  </dd>
                </div>
              ))}
              <dt>お名前</dt>
              <dd>
                {info.name}
                {info.kana && `（${info.kana}）`}
              </dd>
              <dt>電話番号</dt>
              <dd>{info.phone}</dd>
              {info.lineName && (
                <>
                  <dt>LINEの表示名</dt>
                  <dd>{info.lineName}</dd>
                </>
              )}
              <dt>ご来店</dt>
              <dd>{info.visitType === "first" ? "はじめて" : "2回目以降"}</dd>
              {info.message && (
                <>
                  <dt>ご相談・ご要望</dt>
                  <dd>{info.message}</dd>
                </>
              )}
            </dl>
          </div>
          {lineLinked && <p className="small muted">✓ LINEと連携しています。ご予約の確定はこのLINEにお知らせします。</p>}
          <div className="notice notice-sun small">
            送信すると「予約リクエスト」としてお店に届きます。<b>この時点ではまだ予約は確定していません。</b>
            空き状況を確認して、お店からLINEでご連絡します。
          </div>
        </section>
      )}

      {/* 5. 受付結果 */}
      {step === 4 && publicCode && (
        <section style={{ textAlign: "center" }}>
          <svg className="result-icon" viewBox="0 0 72 72" aria-hidden="true">
            <circle cx="36" cy="36" r="34" fill="#fff6dc" stroke="#ffc94a" strokeWidth="3" />
            <path d="M22 37 l9 9 l19 -20" fill="none" stroke="#e0a400" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <h2 style={{ margin: "4px 0" }}>リクエストを受け付けました</h2>
          <p style={{ margin: 0 }}>
            <span className="badge badge-received" style={{ fontSize: 14 }}>受付済み・予約未確定</span>
          </p>
          <div className="card" style={{ textAlign: "left" }}>
            <p className="small muted" style={{ margin: 0 }}>受付番号</p>
            <div className="code-box">{publicCode}</div>
            <p>
              <b>まだご予約は確定していません。</b>
            </p>
            <p className="small">
              お店で空き状況を確認し、LINEでご予約の可否をご連絡します。ご連絡をもって予約確定となります。
              ご希望の日時が埋まっている場合は、別の日時をご相談させていただきます。
            </p>
          </div>
          <p className="small muted">この画面は閉じていただいて大丈夫です。</p>
        </section>
      )}

      {step < 4 && (
        <div className="bottom-bar">
          <div className="inner">
            {step > 0 && (
              <button type="button" className="btn btn-ghost" onClick={goBack} disabled={sending}>
                戻る
              </button>
            )}
            {step < 3 && (
              <button type="button" className="btn btn-coral" onClick={goNext}>
                次へ
              </button>
            )}
            {step === 3 && (
              <button type="button" className="btn btn-coral" onClick={submit} disabled={sending}>
                {sending ? "送信中…" : "この内容でリクエストする"}
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
