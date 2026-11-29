import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { migrations } from "@/db/migrations";

// データベース接続。
// ローカルデモでは「PGlite」（PC内で動くPostgreSQL）を使い、data/pgdata フォルダに保存する。
// → 開発サーバーを再起動してもデータは残る。フォルダを消すとデータも消える。
// 本番では同じSQLをSupabase等のPostgreSQLで使う想定（未接続）。

export type Db = PGlite;

/** 1つの処理中（トランザクション内含む）で使えるクエリ実行の最小インターフェース */
export interface Queryable {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[]; affectedRows?: number }>;
}

export function defaultDataDir(): string {
  return process.env.RESERVATION_DATA_DIR ?? path.join(process.cwd(), "data", "pgdata");
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

// PGliteは同じフォルダを複数のプロセスから同時に開くと壊れるため、簡易ロックで防ぐ
export function acquireLock(dataDir: string) {
  const lockPath = `${dataDir}.lock`;
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  if (fs.existsSync(lockPath)) {
    const pid = Number(fs.readFileSync(lockPath, "utf8"));
    if (pid && pid !== process.pid && isAlive(pid)) {
      throw new Error(
        `データベースを別のプログラム（プロセス番号 ${pid}）が使用中です。開発サーバーを止めてから、もう一度実行してください。`,
      );
    }
  }
  fs.writeFileSync(lockPath, String(process.pid));
  process.once("exit", () => {
    try {
      if (fs.readFileSync(lockPath, "utf8") === String(process.pid)) fs.unlinkSync(lockPath);
    } catch {
      /* 何もしない */
    }
  });
}

export async function runMigrations(db: PGlite): Promise<void> {
  await db.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
  );
  const applied = new Set(
    (await db.query<{ version: string }>("SELECT version FROM schema_migrations")).rows.map((r) => r.version),
  );
  for (const m of migrations) {
    if (applied.has(m.version)) continue;
    await db.transaction(async (tx) => {
      await tx.exec(m.sql);
      await tx.query("INSERT INTO schema_migrations (version) VALUES ($1)", [m.version]);
    });
  }
}

/** dataDir を省略するとメモリ上の一時DB（テスト用・保存されない） */
export async function openDb(dataDir?: string): Promise<PGlite> {
  if (dataDir) acquireLock(dataDir);
  const db = new PGlite({ dataDir, extensions: { btree_gist } });
  await db.exec("SET TIME ZONE 'Asia/Tokyo'");
  await runMigrations(db);
  return db;
}

const globalForDb = globalThis as unknown as { __churaDb?: Promise<PGlite> };

/** アプリ全体で共有するDB（開発中のホットリロードでも1つだけ開く） */
export function getDb(): Promise<PGlite> {
  if (!globalForDb.__churaDb) {
    const dir = defaultDataDir();
    globalForDb.__churaDb = openDb(dir === ":memory:" ? undefined : dir).catch((e) => {
      globalForDb.__churaDb = undefined;
      throw e;
    });
  }
  return globalForDb.__churaDb;
}

/** PostgreSQLのエラーコードを取り出す（23P01 = 排他制約違反＝時間の重なり） */
export function pgErrorCode(e: unknown): string | undefined {
  if (e && typeof e === "object" && "code" in e && typeof (e as { code: unknown }).code === "string") {
    return (e as { code: string }).code;
  }
  return undefined;
}
