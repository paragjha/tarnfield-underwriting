import { readFile } from "node:fs/promises";
import path from "node:path";
import { rows, tx, pool, type Db } from "./db";
import { fileState, sha, type Confirmation, type Doc, type Fact } from "./file-state";
import { workingHoursAgo } from "./format";
import type { Action, OperationsClass, RuleResult } from "./rules";
import { SAMPLES } from "./samples";

export type Submission = {
  id: string; workspace_id: string; ref: string; subject: string; broker_name: string; broker_firm: string; sample_key: string | null;
  received_at: Date; first_response_at: Date | null; ready_at: Date | null; assistant_id: string | null; underwriter_id: string | null;
  status: "received" | "in_review" | "waiting_broker" | "with_underwriter" | "quote_intent" | "declined";
  version: number; return_question: string | null; lock: number;
};
export type Brief = { headline: string; summary: string; points: { text: string; fact_ids: string[] }[]; uncertainties: string[]; operations_class: OperationsClass; operations_reason: string };
export type Recommendation = {
  id: string; run_id: string; version: number; for_user_id: string | null; basis_hash: string; ruleset_version: string; action: Action;
  rules: RuleResult[]; brief: Brief; broker_request: { subject: string; body: string } | null; created_at: Date;
};
export type Step = { seq: number; tool: string; input: any; output: any; is_error: boolean; at: Date };
export type Run = {
  id: string; agent: "intake" | "triage"; status: "running" | "completed" | "failed"; version: number; model: string; prompt_version: string;
  started_by: string; started_at: Date; finished_at: Date | null; error: string | null; recorded: boolean;
  usage: { input: number; cached: number; output: number } | null; steps: Step[];
};
export type Message = { id: string; direction: "in" | "out"; kind: "request" | "reply" | "decision"; subject: string; body: string; actor_id: string; version: number; created_at: Date };
export type Decision = { id: string; version: number; recommendation_id: string | null; action: "quote" | "decline" | "refer"; agrees: boolean | null; reason: string; actor_id: string; refer_to: string | null; snapshot: any; created_at: Date };
export type AuditEvent = { id: string; version: number; actor_id: string; type: string; detail: { text: string; [k: string]: unknown }; at: Date };

export const event = (db: Db, s: { id: string; version: number }, actor: string, type: string, text: string, extra: object = {}, at: Date | null = null) =>
  db.query("insert into audit_events (submission_id, version, actor_id, type, detail, at) values ($1,$2,$3,$4,$5,coalesce($6, now()))", [s.id, s.version, actor, type, { text, ...extra }, at]);

export async function addDocument(db: Db, submissionId: string, d: { name: string; kind: string; content: Buffer; addedIn: number; replaces?: string }) {
  const [r] = await rows<{ id: string }>(db,
    "insert into documents (submission_id, name, kind, content, sha256, added_in, replaces) values ($1,$2,$3,$4,encode(sha256($4),'hex'),$5,$6) returning id",
    [submissionId, d.name, d.kind, d.content, d.addedIn, d.replaces ?? null]);
  return r.id;
}

export const kindOf = (name: string) => (/\.xlsx$/i.test(name) ? "xlsx" : /\.pdf$/i.test(name) ? "pdf" : "email");

export async function createSubmission(db: Db, workspaceId: string, s: { ref: string; subject: string; broker: string; firm: string; receivedAt: Date; sampleKey?: string; files: { name: string; content: Buffer }[] }) {
  const [sub] = await rows<Submission>(db,
    "insert into submissions (workspace_id, ref, subject, broker_name, broker_firm, received_at, sample_key) values ($1,$2,$3,$4,$5,$6,$7) returning *",
    [workspaceId, s.ref, s.subject, s.broker, s.firm, s.receivedAt, s.sampleKey ?? null]);
  const ids = [];
  for (const f of s.files) ids.push(await addDocument(db, sub.id, { name: f.name, kind: kindOf(f.name), content: f.content, addedIn: 1 }));
  await db.query("insert into versions (submission_id, n, document_ids, reason, actor_id, created_at) values ($1,1,$2,'Original submission','broker',$3)", [sub.id, ids, s.receivedAt]);
  await event(db, sub, "broker", "received", `Submission received with ${s.files.length} ${s.files.length === 1 ? "file" : "files"}.`, { files: s.files.map((f) => f.name) }, s.receivedAt);
  return sub;
}

/** Creates the workspace and its five sample submissions the first time a visitor arrives. */
export async function ensureWorkspace(id: string) {
  if ((await rows(pool(), "select 1 from workspaces where id = $1", [id])).length) return;
  await tx(async (db) => {
    const made = await rows(db, "insert into workspaces (id) values ($1) on conflict do nothing returning id", [id]);
    if (!made.length) return;
    for (const s of SAMPLES) {
      const files = await Promise.all(s.files.map(async (name) => ({ name, content: await readFile(path.join(process.cwd(), "samples", s.key, name)) })));
      await createSubmission(db, id, { ref: s.ref, subject: s.subject, broker: s.broker, firm: s.firm, receivedAt: workingHoursAgo(s.hours), sampleKey: s.key, files });
    }
  });
}

export async function loadCore(db: Db, sub: Submission) {
  const docs = await rows(db, `
    select d.id, d.name, d.kind, d.sha256, d.replaces, d.added_in, r.doc_type, r.unreadable_reason, r.run_id
    from versions v join documents d on d.id = any(v.document_ids)
    left join lateral (
      select rd.* from readings rd join agent_runs a on a.id = rd.run_id
      where rd.document_id = d.id and a.status = 'completed' order by a.started_at desc limit 1) r on true
    where v.submission_id = $1 and v.n = $2 order by array_position(v.document_ids, d.id)`, [sub.id, sub.version]);
  const documents: Doc[] = docs.map((d) => ({ id: d.id, name: d.name, kind: d.kind, sha256: d.sha256, type: d.doc_type, unreadable: d.unreadable_reason, replaces: d.replaces, addedIn: d.added_in }));
  const readRuns = docs.filter((d) => d.run_id);
  const facts: Fact[] = (await rows(db, `
    select f.* from facts f join unnest($1::uuid[], $2::uuid[]) as live(document_id, run_id) on f.document_id = live.document_id and f.run_id = live.run_id
    order by f.created_at, f.id`, [readRuns.map((d) => d.id), readRuns.map((d) => d.run_id)]))
    .map((f) => ({ id: f.id, documentId: f.document_id, field: f.field, value: f.value, amount: f.amount, label: f.label, page: f.page, sheet: f.sheet, cell: f.cell, excerpt: f.excerpt }));
  const confirmations: Confirmation[] = (await rows(db, "select * from confirmations where submission_id = $1 order by created_at", [sub.id]))
    .map((c) => ({ id: c.id, field: c.field, value: c.value, amount: c.amount, reason: c.reason, actorId: c.actor_id, sourceDocumentId: c.source_document_id, candidatesHash: c.candidates_hash, createdAt: c.created_at.toISOString() }));
  return { documents, facts, confirmations, state: fileState(documents, facts, confirmations) };
}

export const latestRecommendation = async (db: Db, id: string) =>
  (await rows<Recommendation>(db, "select * from recommendations where submission_id = $1 order by created_at desc limit 1", [id]))[0] ?? null;

export async function findSubmission(db: Db, workspaceId: string, ref: string) {
  return (await rows<Submission>(db, "select * from submissions where workspace_id = $1 and ref = $2", [workspaceId, ref]))[0] ?? null;
}

export async function loadFile(workspaceId: string, ref: string) {
  const db = pool();
  const sub = await findSubmission(db, workspaceId, ref);
  if (!sub) return null;
  const [core, runs, steps, recommendations, messages, decisions, events, versions, policy] = await Promise.all([
    loadCore(db, sub),
    rows<Run>(db, "select * from agent_runs where submission_id = $1 order by started_at desc", [sub.id]),
    rows<Step & { run_id: string }>(db, "select s.* from run_steps s join agent_runs r on r.id = s.run_id where r.submission_id = $1 order by s.seq", [sub.id]),
    rows<Recommendation>(db, "select * from recommendations where submission_id = $1 order by created_at desc", [sub.id]),
    rows<Message>(db, "select * from messages where submission_id = $1 order by created_at", [sub.id]),
    rows<Decision>(db, "select * from decisions where submission_id = $1 order by created_at", [sub.id]),
    rows<AuditEvent>(db, "select * from audit_events where submission_id = $1 order by id", [sub.id]),
    rows<{ n: number; reason: string; actor_id: string; created_at: Date }>(db, "select n, reason, actor_id, created_at from versions where submission_id = $1 order by n", [sub.id]),
    rows<{ policy_ref: string; status: string; data: any; updated_at: Date }>(db, "select * from policy_records where submission_id = $1", [sub.id]),
  ]);
  for (const r of runs) r.steps = steps.filter((s) => s.run_id === r.id);
  const recommendation = recommendations[0] ?? null;
  return {
    sub, ...core, runs, recommendations, messages, decisions, events, versions, policy: policy[0] ?? null, recommendation,
    current: !!recommendation && recommendation.basis_hash === core.state.basisHash && recommendation.version === sub.version,
    live: runs.find((r) => r.status === "running") ?? null,
  };
}
export type File = NonNullable<Awaited<ReturnType<typeof loadFile>>>;
export { sha };
