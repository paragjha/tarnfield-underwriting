// Real database, scripted model. The script is a test double only; the product never uses one.
import "./local-db.mts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Client } from "../src/lib/agents";
import { pool } from "../src/lib/db";
import { ensureWorkspace, findSubmission, loadFile } from "../src/lib/store";
import * as w from "../src/lib/workflow";

after(() => pool().end());

type Call = [string, object];
/** Plays a list of turns. Each turn sees the prompt text and the last tool results. */
function scripted(plays: Record<"intake" | "triage", ((prompt: string, last: any[]) => Call[])[]>): Client {
  return { messages: { create: async (req: any) => {
    const agent = req.system.startsWith("You are the intake") ? "intake" : "triage";
    const turn = req.messages.filter((m: any) => m.role === "assistant").length;
    const tail = req.messages.at(-1).content;
    const calls = plays[agent][turn](req.messages[0].content, Array.isArray(tail) ? tail.map((r: any) => JSON.parse(r.content)) : []);
    return { stop_reason: calls.length ? "tool_use" : "refusal", usage: { input_tokens: 1, output_tokens: 1 }, content: calls.map(([name, input], i) => ({ type: "tool_use", id: `t${turn}_${i}`, name, input })) };
  } } } as unknown as Client;
}
const listed = (prompt: string) => JSON.parse(prompt.slice(prompt.indexOf("["))) as { document_id: string; name: string; parts: string[] }[];
const N = { page: null, sheet: null, cell: null, amount: null, label: null };
const TYPES: Record<string, string> = { "broker-email.txt": "cover_note", "application.pdf": "application", "values.xlsx": "schedule", "loss-run.pdf": "loss_run" };

function facts(d: { document_id: string; name: string }, x: { insured: string; ops: string; tiv: number; locs: number[] }) {
  const f = (o: object) => ({ ...N, document_id: d.document_id, ...o });
  if (d.name === "application.pdf") return [
    f({ field: "insured_name", value: x.insured, page: 1, excerpt: x.insured }), f({ field: "effective_date", value: "2027-03-01", page: 1, excerpt: "03/01/2027" }),
    f({ field: "operations", value: x.ops, page: 1, excerpt: x.ops }), f({ field: "stated_total_value", value: "tiv", amount: x.tiv, page: 2, excerpt: "$" + x.tiv.toLocaleString("en-US") }),
    f({ field: "liability_limit", value: "1M", amount: 1_000_000, page: 2, excerpt: "$1,000,000 each occurrence" })];
  if (d.name === "values.xlsx") return x.locs.map((amount, i) => f({ field: "location_value", value: "v", amount, label: `Location ${i + 1}`, sheet: "Locations", cell: `D${i + 2}`, excerpt: String(amount) }));
  if (d.name === "broker-email.txt") return [f({ field: "effective_date", value: "2027-03-01", page: 1, excerpt: "March 1, 2027" })];
  if (d.name === "loss-run.pdf") return [f({ field: "insured_name", value: x.insured, page: 1, excerpt: x.insured }), f({ field: "loss_history", value: "1 claim", page: 1, excerpt: "1 claim reported in the period" })];
  if (d.name.startsWith("broker-reply")) return [f({ field: "stated_total_value", value: "5.4M", amount: 5_400_000, page: 1, excerpt: "The $5.4M schedule is current" })];
  return [];
}
const northline = { insured: "Northline Office Supply, Inc.", ops: "Wholesale and retail sale of paper goods", tiv: 4_800_000, locs: [2_900_000, 2_500_000] };
const model = (cls = "wholesale_retail", x = northline) => scripted({
  intake: [
    (p) => listed(p).flatMap((d) => d.parts.map((part): Call => (part.startsWith("page") ? ["read_page", { document_id: d.document_id, page: +part.slice(5) }] : ["read_sheet", { document_id: d.document_id, sheet: part.slice(6) }]))),
    (p) => [["record_facts", { facts: listed(p).flatMap((d) => facts(d, x)) }]],
    (p) => [["finish_intake", { documents: listed(p).map((d) => ({ document_id: d.document_id, type: TYPES[d.name] ?? "broker_reply", unreadable_reason: null })) }]],
  ],
  triage: [
    () => [["get_file", {}]],
    (_, [file]) => [["classify_operations", { class: cls, fact_id: file.facts.find((f: any) => f.field === "operations").id, reason: "Test." }], ["evaluate_rules", {}], ["draft_broker_request", { subject: "Question", body: "Which total is right?" }]],
    (_, r) => [["submit_brief", { suggested_action: r[1].action, headline: "H", summary: "S", points: [], uncertainties: [] }]],
  ],
});

async function setup() {
  const workspaceId = randomUUID();
  await ensureWorkspace(workspaceId);
  const as = async (actorId: string, ref = "TF-1042") => ({ workspaceId, actorId, ref, lock: (await findSubmission(pool(), workspaceId, ref))!.lock });
  const file = async (ref = "TF-1042") => (await loadFile(workspaceId, ref))!;
  return { workspaceId, as, file };
}
async function toUnderwriter(cls?: string) {
  const t = await setup();
  await w.claim(await t.as("mia"));
  await (await w.startRead(await t.as("mia")))(model(cls));
  await w.confirmField(await t.as("mia"), { field: "total_insured_value", choice: "1", reason: "Schedule is newer." });
  await w.confirmAgreed(await t.as("mia"));
  await (await w.prepareBrief(await t.as("mia"), "alex"))(model(cls));
  await w.handOff(await t.as("mia"), "alex");
  return t;
}
const reason = "Above my limit, so a senior should look.";

test("northline from first read to senior decision, with the first decision kept as it was", { concurrency: false }, async () => {
  const t = await setup();
  await w.claim(await t.as("mia"));
  await (await w.startRead(await t.as("mia")))(model());
  let f = await t.file();
  assert.deepEqual(f.runs.map((r) => [r.agent, r.status]), [["triage", "completed"], ["intake", "completed"]]);
  assert.equal(f.recommendation!.action, "needs_info");
  assert.equal(f.state.fields.find((x) => x.key === "total_insured_value")!.state, "conflict");
  await assert.rejects(w.confirmField(await t.as("mia"), { field: "total_insured_value", choice: "1" }), /say why/);
  await assert.rejects(w.prepareBrief(await t.as("mia"), "alex"), /Confirm every field/);

  await w.sendRequest(await t.as("mia"), { subject: "Total value", body: "Which of the two totals is current, please?" });
  await (await w.receiveReply(await t.as("mia"), "The $5.4M schedule is current. The application predates our Dayton expansion."))(model());
  f = await t.file();
  assert.equal(f.sub.version, 2);
  assert.equal(f.runs.length, 4);
  assert.equal(f.state.fields.find((x) => x.key === "total_insured_value")!.candidates.length, 2, "both figures stay visible");

  await w.confirmField(await t.as("mia"), { field: "total_insured_value", choice: "1", reason: "Broker reply." });
  await w.confirmAgreed(await t.as("mia"));
  await (await w.prepareBrief(await t.as("mia"), "alex"))(model());
  await w.handOff(await t.as("mia"), "alex");
  f = await t.file();
  assert.equal(f.recommendation!.action, "refer");
  assert.equal(f.policy!.status, "Draft");
  const d = { reason, confirmed: true, recommendationId: f.recommendation!.id };
  await assert.rejects(w.decide(await t.as("alex"), { ...d, action: "quote" }), /above your \$5,000,000 limit/);
  await assert.rejects(w.decide(await t.as("priya"), { ...d, action: "quote" }), /with Alex Rivera/);
  await assert.rejects(w.decide(await t.as("mia"), { ...d, action: "refer", referTo: "priya" }), /Only an underwriter/);
  await assert.rejects(w.decide(await t.as("alex"), { ...d, action: "refer", referTo: "alex" }), /higher authority/);
  await assert.rejects(w.decide(await t.as("alex"), { ...d, action: "refer", referTo: "priya", confirmed: false }), /Tick the box/);
  await assert.rejects(w.decide(await t.as("alex"), { ...d, action: "refer", referTo: "priya", reason: "ok" }), /reason/);

  await ((await w.decide(await t.as("alex"), { ...d, action: "refer", referTo: "priya" })) as any)(model());
  f = await t.file();
  assert.equal(f.sub.underwriter_id, "priya");
  assert.equal(f.sub.first_response_at !== null, true);
  assert.equal(f.recommendation!.action, "quote", "the same exposure is inside the senior limit");
  await w.decide(await t.as("priya"), { action: "quote", reason: "Sprinklered, one small closed loss.", confirmed: true, recommendationId: f.recommendation!.id });
  f = await t.file();
  assert.equal(f.sub.status, "quote_intent");
  const first = f.decisions[0];
  assert.deepEqual([first.action, first.actor_id, first.snapshot.recommendation.action, first.snapshot.exposure, first.snapshot.decided_by.limit], ["refer", "alex", "refer", 5_400_000, 5_000_000]);
  await assert.rejects(w.confirmAgreed(await t.as("mia")), /closed/);
});

test("a double click records one decision", async () => {
  const t = await toUnderwriter("fireworks_manufacturing");
  const f = await t.file(), ctx = await t.as("alex");
  assert.equal(f.recommendation!.action, "decline");
  const go = () => w.decide(ctx, { action: "decline", reason: "Fireworks work is outside the guide.", confirmed: true, recommendationId: f.recommendation!.id });
  const both = await Promise.allSettled([go(), go()]);
  assert.deepEqual(both.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  assert.equal((await t.file()).decisions.length, 1);
});

test("a screen opened before a change cannot decide, and records cannot be rewritten", async () => {
  const t = await toUnderwriter();
  const old = await t.as("alex"), id = (await t.file()).recommendation!.id;
  await w.returnToAssistant(await t.as("alex"), "Is the Dayton building sprinklered?");
  await assert.rejects(w.decide(old, { action: "refer", referTo: "priya", reason, confirmed: true, recommendationId: id }), /changed since you opened/);
  const f = await t.file();
  assert.equal(f.sub.status, "in_review");
  assert.equal(f.sub.return_question, "Is the Dayton building sprinklered?");
  await assert.rejects(pool().query("update audit_events set type = 'x' where submission_id = $1", [f.sub.id]), /append-only/);
  await assert.rejects(pool().query("delete from facts where document_id = $1", [f.documents.find((d) => d.kind === "pdf")!.id]), /append-only/);
});

test("changing a spreadsheet cell reads only the new file and reopens the value", async () => {
  const t = await toUnderwriter();
  await w.returnToAssistant(await t.as("alex"), "Please check the Dayton value.");
  const before = await t.file(), sheet = before.documents.find((d) => d.kind === "xlsx")!;
  await (await w.editSheet(await t.as("mia"), sheet.id, [{ sheet: "Locations", cell: "D3", value: 1_900_000 }]))(model(undefined, { ...northline, locs: [2_900_000, 1_900_000] }));
  const f = await t.file();
  assert.equal(f.runs.find((r) => r.agent === "intake")!.steps.filter((s) => s.tool.startsWith("read_")).length, 1);
  const tiv = f.state.fields.find((x) => x.key === "total_insured_value")!;
  assert.equal(tiv.state, "agreed");
  assert.equal(tiv.candidates[0].amount, 4_800_000);
  assert.equal(f.state.fields.filter((x) => x.state === "confirmed").length, 5, "untouched confirmations still stand");
});

test("a failed run is visible, leaves no facts behind and can be retried", async () => {
  const t = await setup();
  await w.claim(await t.as("mia"));
  await (await w.startRead(await t.as("mia")))({ messages: { create: async () => { throw new Error("network down"); } } } as unknown as Client);
  let f = await t.file();
  assert.deepEqual([f.runs.length, f.runs[0].status, f.facts.length], [1, "failed", 0]);
  assert.match(f.events.at(-1)!.detail.text, /Intake agent failed/);
  await (await w.startRead(await t.as("mia")))(scripted({ intake: [() => []], triage: [] }));
  f = await t.file();
  assert.match(f.runs[0].error!, /declined to process/);
  await (await w.startRead(await t.as("mia")))(model());
  assert.equal((await t.file()).recommendation!.action, "needs_info");
});

test("the agent loop refuses facts and figures the documents do not contain", async () => {
  const t = await setup();
  await w.claim(await t.as("mia"));
  const good = model();
  let lied = false;
  const liar = { messages: { create: async (req: any) => {
    const res: any = await (good.messages.create as any)(req);
    const rec = res.content.find((c: any) => c.name === "record_facts");
    if (rec && !lied) { lied = true; rec.input.facts.push({ ...rec.input.facts.find((f: any) => f.field === "stated_total_value"), amount: 9_000_000 }); }
    return res;
  } } } as unknown as Client;
  await (await w.startRead(await t.as("mia")))(liar);
  const f = await t.file();
  assert.equal(f.facts.some((x) => x.amount === 9_000_000), false);
  assert.match(JSON.stringify(f.runs.find((r) => r.agent === "intake")!.steps), /does not contain the amount 9000000/);
});

test("visitors cannot see each other's files", async () => {
  const a = await setup(), b = await setup();
  await w.claim(await a.as("mia"));
  assert.equal((await b.file()).sub.assistant_id, null);
  const doc = (await a.file()).documents.find((d) => d.kind === "xlsx")!;
  await w.claim(await b.as("mia"));
  await assert.rejects(w.editSheet(await b.as("mia"), doc.id, [{ sheet: "Locations", cell: "D2", value: 1 }]), /Only spreadsheets/);
});

test("when the agents are down a person can still take the file to a decision, and the record says so", async () => {
  const t = await setup();
  const down = { messages: { create: async () => { throw new Error("network down"); } } } as unknown as Client;
  await w.claim(await t.as("mia"));
  await (await w.startRead(await t.as("mia")))(down);
  const source = (await t.file()).documents.find((d) => d.name === "application.pdf")!.id;
  const typed = { insured_name: northline.insured, effective_date: "2027-03-01", operations: northline.ops, total_insured_value: "5400000", liability_limit: "1000000", loss_history: "One claim" };
  for (const [field, value] of Object.entries(typed)) await w.confirmField(await t.as("mia"), { field: field as any, choice: "typed", typed: value, sourceDocumentId: source, reason: "Read by hand." });
  await w.handOff(await t.as("mia"), "alex");
  const d = { reason: "Read it myself, no concerns found.", confirmed: true, recommendationId: "" };
  await assert.rejects(w.decide(await t.as("alex"), { ...d, action: "quote" }), /above your \$5,000,000 limit/);
  await (await w.decide(await t.as("alex"), { ...d, action: "refer", referTo: "priya" }) as any)(down);
  await w.decide(await t.as("priya"), { ...d, action: "quote" });
  const f = await t.file();
  assert.equal(f.sub.status, "quote_intent");
  assert.deepEqual(f.decisions.map((x) => [x.recommendation_id, x.agrees, x.snapshot.recommendation]), [[null, null, null], [null, null, null]]);
  assert.match(f.events.find((e) => e.type === "handed_off")!.detail.text, /no agent brief because the agent run failed/);
});

test("a brief cannot be skipped while the agents are working", async () => {
  const t = await toUnderwriter();
  await assert.rejects(w.decide(await t.as("alex"), { action: "decline", reason: "Skipping the brief here.", confirmed: true, recommendationId: "" }), /out of date/);
  await w.returnToAssistant(await t.as("alex"), "Please check the Dayton value.");
  await assert.rejects(w.handOff(await t.as("mia"), "priya"), /Prepare the brief/);
});

test("every tool schema sent to the model stays inside what strict tools accept", async () => {
  const t = await toUnderwriter();
  const sent = new Map<string, unknown>(), inner = model(undefined, { ...northline, locs: [2_900_000, 2_400_000] });
  const spy = { messages: { create: async (req: any) => { for (const x of req.tools) sent.set(x.name, x.input_schema); return (inner.messages.create as any)(req); } } } as unknown as Client;
  await w.returnToAssistant(await t.as("alex"), "Please check the Dayton value.");
  const sheet = (await t.file()).documents.find((d) => d.kind === "xlsx")!;
  await (await w.editSheet(await t.as("mia"), sheet.id, [{ sheet: "Locations", cell: "D3", value: 2_400_000 }]))(spy);
  assert.equal(sent.size, 9);
  const allowed = new Set(["type", "properties", "required", "additionalProperties", "items", "enum", "anyOf", "description"]);
  const walk = (x: any): void => {
    for (const k of Object.keys(x)) assert.ok(allowed.has(k), `${k} is not allowed in a strict tool`);
    if (x.type === "object") assert.equal(x.additionalProperties, false);
    if (x.anyOf) assert.ok(!x.type);
    [...Object.values(x.properties ?? {}), ...(x.anyOf ?? []), ...(x.items ? [x.items] : [])].forEach(walk);
  };
  sent.forEach(walk);
});
