// In-process Postgres for tests. One connection, so transactions take turns.
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const lite = await PGlite.create({ parsers: { 1700: Number } });
await lite.exec(readFileSync("db/schema.sql", "utf8"));
const query = async (text: string, values?: unknown[]) => {
  const r = await lite.query<Record<string, unknown>>(text, values);
  for (const row of r.rows) for (const k in row) if (row[k] instanceof Uint8Array) row[k] = Buffer.from(row[k] as Uint8Array);
  return r;
};
let queue = Promise.resolve();
const connect = async () => {
  let release!: () => void;
  const turn = queue;
  queue = new Promise((r) => (release = r));
  await turn;
  return { query, release };
};
(globalThis as any).pool = { query: async (t: string, v?: unknown[]) => { const c = await connect(); try { return await c.query(t, v); } finally { c.release(); } }, connect, end: () => lite.close() };
