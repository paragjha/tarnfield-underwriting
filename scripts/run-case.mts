// Runs both agents on one sample against the real model and database: npm run case -- northline
import { randomUUID } from "node:crypto";
import { gateway } from "../src/lib/agents";
import { pool } from "../src/lib/db";
import { SAMPLES } from "../src/lib/samples";
import { ensureWorkspace, findSubmission, loadFile } from "../src/lib/store";
import { claim, editSheet, startRead } from "../src/lib/workflow";

const [key, edit] = process.argv.slice(2);
const sample = SAMPLES.find((s) => s.key === key)!;
const workspaceId = randomUUID();
await ensureWorkspace(workspaceId);
const ctx = async () => ({ workspaceId, actorId: "mia", ref: sample.ref, lock: (await findSubmission(pool(), workspaceId, sample.ref))!.lock });
const client = gateway(process.env.VERCEL_OIDC_TOKEN!);
const show = async (label: string) => {
  const f = (await loadFile(workspaceId, sample.ref))!;
  console.log(`\n== ${key}: ${label}`);
  for (const r of [...f.runs].reverse()) console.log(`${r.agent} ${r.status} ${r.error ?? ""} ${((+r.finished_at! - +r.started_at) / 1000).toFixed(0)}s ${JSON.stringify(r.usage)} tools: ${r.steps.map((s) => s.tool + (s.is_error ? "(refused: " + JSON.stringify(s.output).slice(0, 160) + ")" : "")).join(" > ")}`);
  for (const x of f.state.fields) console.log(` ${x.label}: ${x.state} | ${x.candidates.map((c) => c.value).join(" || ")}`);
  console.log(` action: ${f.recommendation?.action} | ${f.recommendation?.brief.operations_class}\n ${f.recommendation?.brief.headline}\n ${f.recommendation?.brief.summary}\n uncertain: ${f.recommendation?.brief.uncertainties.join(" / ")}`);
  if (f.recommendation?.broker_request) console.log(` REQUEST ${f.recommendation.broker_request.subject}\n${f.recommendation.broker_request.body}`);
  return f;
};
await claim(await ctx());
await (await startRead(await ctx()))(client);
const f = await show("first read");
if (edit) {
  const [cell, value] = edit.split("=");
  await (await editSheet(await ctx(), f.documents.find((d) => d.kind === "xlsx")!.id, [{ sheet: "Locations", cell, value: +value }]))(client);
  await show(`after ${edit}`);
}
await pool().end();
