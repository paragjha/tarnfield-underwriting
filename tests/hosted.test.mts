// Real row locking on the hosted database: npm run test:hosted
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { pool } from "../src/lib/db";
import { ensureWorkspace, loadFile } from "../src/lib/store";
import { claim } from "../src/lib/workflow";

test("two people claiming the same file at the same moment: one wins", async () => {
  const workspaceId = randomUUID();
  await ensureWorkspace(workspaceId);
  const go = (actorId: string) => claim({ workspaceId, actorId, ref: "TF-1042", lock: 0 });
  const r = await Promise.allSettled([go("mia"), go("ben")]);
  assert.deepEqual(r.map((x) => x.status).sort(), ["fulfilled", "rejected"]);
  assert.equal((await loadFile(workspaceId, "TF-1042"))!.events.filter((e) => e.type === "claimed").length, 1);
  await pool().end();
});
