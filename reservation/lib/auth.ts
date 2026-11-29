import bcrypt from "bcryptjs";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getIronSession, type SessionOptions } from "iron-session";
import type { Queryable } from "@/lib/db";
import { hashIp } from "@/lib/reservations";

// 管理者ログイン。ログインIDとパスワード（ハッシュ化したもの）は環境変数 .env.local に保存する。
// ソースコードやGitには秘密情報を書かない。初期設定は `npm run setup` で作成する。

export interface AdminSession {
  isAdmin?: boolean;
  loginId?: string;
}

export function authConfigError(): string | null {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) return "SESSION_SECRET が未設定です";
  if (!process.env.ADMIN_LOGIN_ID || !process.env.ADMIN_PASSWORD_HASH_B64) return "管理者ログイン情報が未設定です";
  return null;
}

function sessionOptions(): SessionOptions {
  return {
    password: process.env.SESSION_SECRET ?? "",
    cookieName: "chura_rsv_admin",
    cookieOptions: {
      // HTTPSで公開する時は COOKIE_SECURE=true にする（ローカルのhttpでは保存されないため既定はfalse）
      secure: process.env.COOKIE_SECURE === "true",
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 12,
    },
  };
}

export async function getAdminSession() {
  if (authConfigError()) return null;
  return getIronSession<AdminSession>(await cookies(), sessionOptions());
}

/** 管理者でなければログイン画面へ。管理者用のすべての画面・操作の最初に呼ぶ。 */
export async function requireAdmin(): Promise<{ loginId: string }> {
  const session = await getAdminSession();
  const loginId = session?.loginId;
  if (!session?.isAdmin || !loginId || loginId !== process.env.ADMIN_LOGIN_ID) {
    redirect("/admin/login");
  }
  return { loginId };
}

export async function clientIpHash(): Promise<string> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
  return hashIp(ip);
}

export const LOGIN_LIMIT = { perIp: 5, global: 30, windowMinutes: 15 };

export async function isLoginLocked(db: Queryable, ipHash: string, now = new Date()): Promise<boolean> {
  const since = new Date(now.getTime() - LOGIN_LIMIT.windowMinutes * 60 * 1000);
  const r = await db.query<{ ip: number; total: number }>(
    `SELECT count(*) FILTER (WHERE ip_hash = $1)::int AS ip, count(*)::int AS total
     FROM admin_login_attempts WHERE NOT success AND at > $2`,
    [ipHash, since],
  );
  return r.rows[0].ip >= LOGIN_LIMIT.perIp || r.rows[0].total >= LOGIN_LIMIT.global;
}

export async function checkAdminCredentials(loginId: string, password: string): Promise<boolean> {
  const expectedId = process.env.ADMIN_LOGIN_ID ?? "";
  const b64 = process.env.ADMIN_PASSWORD_HASH_B64 ?? "";
  if (!expectedId || !b64) return false;
  const hash = Buffer.from(b64, "base64").toString("utf8");
  // IDが違っても比較処理は行い、応答時間の差でIDを推測されにくくする
  const ok = await bcrypt.compare(password, hash);
  return ok && loginId === expectedId;
}
