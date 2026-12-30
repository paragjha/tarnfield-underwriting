import pg from "pg";

pg.types.setTypeParser(1700, Number);
const g = globalThis as unknown as { pool?: pg.Pool };
export const pool = () =>
  (g.pool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL!.replace("sslmode=require", "sslmode=verify-full"), max: 5, idleTimeoutMillis: 10_000 }));

export type Db = { query: (text: string, values?: unknown[]) => Promise<{ rows: any[] }> };
export const rows = async <T = any>(db: Db, text: string, values?: unknown[]) => (await db.query(text, values)).rows as T[];

export async function tx<T>(fn: (db: Db) => Promise<T>) {
  const c = await pool().connect();
  try {
    await c.query("begin");
    const out = await fn(c);
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
