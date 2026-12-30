import ExcelJS from "exceljs";
import { pool, rows, tx, type Db } from "./db";
import { execute, MODEL, PROMPT_VERSION, type Client } from "./agents";
import { parseDocument } from "./evidence";
import { MONEY, type FieldKey } from "./file-state";
import { usd } from "./format";
import { higherAuthority, nameOf, person, type Person } from "./people";
import { ACTION_LABEL, RULESET } from "./rules";
import { addDocument, createSubmission, event, findSubmission, kindOf, latestRecommendation, loadCore, sha, type Submission } from "./store";

/** Something the person can fix. The message is shown to them. */
export class Refused extends Error {}
const refuse = (m: string): never => { throw new Refused(m); };

export type Ctx = { workspaceId: string; actorId: string; ref: string; lock: number };
const RUNS_PER_VISITOR = Number(process.env.RUNS_PER_VISITOR ?? 40);
const RUNS_PER_DAY = Number(process.env.RUNS_PER_DAY ?? 200);
export const MAX_UPLOAD = 3_500_000;

const closed = (s: Submission) => s.status === "quote_intent" || s.status === "declined";

/** Every change locks the file, checks the person saw its latest state, and bumps the lock. */
async function change<T>(ctx: Ctx, role: Person["role"], fn: (db: Db, s: Submission, me: Person) => Promise<T>) {
  const me = person(ctx.actorId);
  if (!me || me.role !== role) refuse(role === "assistant" ? "Only an underwriting assistant can do this." : "Only an underwriter can do this.");
  return tx(async (db) => {
    const [s] = await rows<Submission>(db, "select * from submissions where workspace_id = $1 and ref = $2 for update", [ctx.workspaceId, ctx.ref]);
    if (!s) refuse("That submission does not exist.");
    if (s.lock !== ctx.lock) refuse("This file changed since you opened it. Check the latest version, then try again.");
    const out = await fn(db, s, me!);
    await db.query("update submissions set lock = lock + 1 where id = $1", [s.id]);
    return out;
  });
}
const mine = (s: Submission, me: Person) => {
  if (closed(s)) refuse("This file is closed.");
  if (s.assistant_id !== me.id) refuse(s.assistant_id ? `${nameOf(s.assistant_id)} owns this file. Take it over first.` : "Claim this file first.");
};

async function openRun(db: Db, s: Submission, agent: "intake" | "triage", startedBy: string) {
  await db.query("update agent_runs set status = 'failed', finished_at = now(), error = 'The run was interrupted.' where submission_id = $1 and status = 'running' and started_at < now() - interval '6 minutes'", [s.id]);
  const [n] = await rows<{ live: number; mine: number; today: number }>(db, `select
    count(*) filter (where submission_id = $1 and status = 'running')::int as live,
    count(*) filter (where workspace_id = $2)::int as mine,
    count(*) filter (where started_at > now() - interval '1 day')::int as today
    from agent_runs where not recorded`, [s.id, s.workspace_id]);
  if (n.live) refuse("The agents are already working on this file.");
  if (n.mine >= RUNS_PER_VISITOR || n.today >= RUNS_PER_DAY) refuse("This demo has reached its limit for agent runs. Files that were already read still work.");
  const [r] = await rows<{ id: string }>(db,
    "insert into agent_runs (workspace_id, submission_id, version, agent, model, prompt_version, started_by) values ($1,$2,$3,$4,$5,$6,$7) returning id",
    [s.workspace_id, s.id, s.version, agent, MODEL, PROMPT_VERSION, startedBy]);
  return r.id;
}

type Work = (client: Client) => Promise<void>;
const fresh = async (s: Submission) => (await rows<Submission>(pool(), "select * from submissions where id = $1", [s.id]))[0];

/** Reads whatever has not been read, then prepares a first triage. Returns the work so the caller can run it in the background. */
async function queueRead(db: Db, s: Submission, by: string): Promise<Work> {
  const { documents } = await loadCore(db, s);
  const unread = documents.some((d) => !d.type);
  const first = await openRun(db, s, unread ? "intake" : "triage", by);
  return async (client) => {
    if (!(await execute(first, s, unread ? "intake" : "triage", client)) || !unread) return;
    const now = await fresh(s);
    if (now.version !== s.version) return;
    await execute(await tx((d) => openRun(d, now, "triage", by)), now, "triage", client);
  };
}

export const claim = (ctx: Ctx) => change(ctx, "assistant", async (db, s, me) => {
  if (closed(s)) refuse("This file is closed.");
  await db.query("update submissions set assistant_id = $2, status = case when status = 'received' then 'in_review' else status end where id = $1", [s.id, me.id]);
  await event(db, s, me.id, "claimed", s.assistant_id ? `${me.name} took over from ${nameOf(s.assistant_id)}.` : `${me.name} claimed the file.`);
});

export const startRead = (ctx: Ctx) => change(ctx, "assistant", async (db, s, me) => { mine(s, me); return queueRead(db, s, me.id); });

export const confirmField = (ctx: Ctx, input: { field: FieldKey; choice: string; typed?: string; sourceDocumentId?: string; reason?: string }) =>
  change(ctx, "assistant", async (db, s, me) => {
    mine(s, me);
    if (s.status === "with_underwriter") refuse("The underwriter has this file. They can return it to you.");
    const { state, documents } = await loadCore(db, s);
    const f = state.fields.find((x) => x.key === input.field) ?? refuse("Unknown field.");
    const reason = input.reason?.trim() || null;
    let value: string, amount: number | null = null, source: string;
    if (input.choice === "typed") {
      value = input.typed?.trim() || refuse("Enter the value from the source.");
      if (MONEY.includes(input.field)) {
        amount = Number(value.replace(/[$,\s]/g, ""));
        if (!(amount > 0)) refuse("Enter a dollar amount, for example 5400000.");
        value = usd(amount);
      }
      if (input.field === "effective_date" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) refuse("Enter the date as YYYY-MM-DD.");
      source = documents.find((d) => d.id === input.sourceDocumentId)?.id ?? refuse("Choose the document this value comes from.");
      if (!reason) refuse("Say why this value is right.");
    } else {
      const c = f.candidates[Number(input.choice)] ?? refuse("Choose a value.");
      ({ value, amount } = c);
      source = c.documentIds[0];
      if (f.state === "conflict" && !reason) refuse("The documents disagree, so say why this value is right.");
    }
    await db.query("insert into confirmations (submission_id, version, field, value, amount, source_document_id, reason, candidates_hash, actor_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [s.id, s.version, input.field, value, amount, source, reason, f.hash, me.id]);
    await event(db, s, me.id, "confirmed", `${f.label} ${input.choice === "typed" ? "corrected to" : "confirmed as"} ${value}.`, { field: f.key, reason, seen: f.candidates.map((c) => c.value) });
  });

export const confirmAgreed = (ctx: Ctx) => change(ctx, "assistant", async (db, s, me) => {
  mine(s, me);
  const { state } = await loadCore(db, s);
  const agreed = state.fields.filter((f) => f.state === "agreed");
  if (!agreed.length) refuse("Nothing is waiting for a simple confirmation.");
  for (const f of agreed) {
    const c = f.candidates[0];
    await db.query("insert into confirmations (submission_id, version, field, value, amount, source_document_id, candidates_hash, actor_id) values ($1,$2,$3,$4,$5,$6,$7,$8)",
      [s.id, s.version, f.key, c.value, c.amount, c.documentIds[0], f.hash, me.id]);
  }
  await event(db, s, me.id, "confirmed", `Checked and confirmed: ${agreed.map((f) => f.label).join(", ")}.`, { values: agreed.map((f) => [f.label, f.candidates[0].value]) });
});

export const sendRequest = (ctx: Ctx, m: { subject: string; body: string }) => change(ctx, "assistant", async (db, s, me) => {
  mine(s, me);
  if (s.status !== "in_review") refuse("This file is not in review.");
  if (!m.subject.trim() || m.body.trim().length < 20) refuse("Write a subject and a message first.");
  await db.query("insert into messages (submission_id, direction, kind, subject, body, actor_id, version) values ($1,'out','request',$2,$3,$4,$5)", [s.id, m.subject.trim(), m.body.trim(), me.id, s.version]);
  await db.query("update submissions set status = 'waiting_broker', return_question = null, first_response_at = coalesce(first_response_at, now()) where id = $1", [s.id]);
  await event(db, s, me.id, "request_sent", `${me.name} sent one request to ${s.broker_name}.`, { subject: m.subject.trim() });
});

async function newVersion(db: Db, s: Submission, reason: string, actor: string, add: { name: string; content: Buffer; replaces?: string }[]) {
  const [v] = await rows<{ document_ids: string[] }>(db, "select document_ids from versions where submission_id = $1 and n = $2", [s.id, s.version]);
  let ids = v.document_ids;
  const n = s.version + 1;
  for (const f of add) {
    const id = await addDocument(db, s.id, { name: f.name, kind: kindOf(f.name), content: f.content, addedIn: n, replaces: f.replaces });
    ids = f.replaces ? ids.map((x) => (x === f.replaces ? id : x)) : [...ids, id];
  }
  await db.query("insert into versions (submission_id, n, document_ids, reason, actor_id) values ($1,$2,$3,$4,$5)", [s.id, n, ids, reason, actor]);
  const [next] = await rows<Submission>(db, "update submissions set version = $2, status = 'in_review', underwriter_id = null where id = $1 returning *", [s.id, n]);
  await event(db, next, actor, "new_version", `Version ${n}: ${reason}`, { files: add.map((f) => f.name) });
  return next;
}

export async function checkUpload(name: string, content: Buffer) {
  if (!/\.(pdf|xlsx)$/i.test(name)) refuse("Upload a PDF or an XLSX file.");
  if (content.length > MAX_UPLOAD) refuse("Files can be up to 3.5 MB in this demo.");
  const p = await parseDocument(kindOf(name), content).catch(() => refuse(`${name} could not be opened. It may be damaged or password protected.`));
  if (p.kind === "text" ? p.pages.length > 40 : p.sheets.length > 10) refuse("Files can have up to 40 pages or 10 sheets in this demo.");
}

/** The simulated inbox: the broker's answer becomes a document, and only the new document is read. */
export const receiveReply = (ctx: Ctx, body: string, file?: { name: string; content: Buffer }) => change(ctx, "assistant", async (db, s, me) => {
  mine(s, me);
  if (s.status !== "waiting_broker") refuse("There is no open request to reply to.");
  if (body.trim().length < 5) refuse("Write the broker's reply first.");
  const n = (await rows(db, "select 1 from messages where submission_id = $1 and kind = 'reply'", [s.id])).length + 1;
  await db.query("insert into messages (submission_id, direction, kind, subject, body, actor_id, version) values ($1,'in','reply',$2,$3,'broker',$4)", [s.id, `Re: ${s.subject}`, body.trim(), s.version + 1]);
  const next = await newVersion(db, s, `${s.broker_name} replied`, "broker", [{ name: `broker-reply-${n}.txt`, content: Buffer.from(body.trim()) }, ...(file ? [file] : [])]);
  return queueRead(db, next, me.id);
});

export const replaceDocument = (ctx: Ctx, documentId: string, file: { name: string; content: Buffer }) => change(ctx, "assistant", async (db, s, me) => {
  mine(s, me);
  const { documents } = await loadCore(db, s);
  const old = documents.find((d) => d.id === documentId) ?? refuse("That document is not in the current version.");
  if (kindOf(file.name) !== old.kind) refuse(`Replace ${old.name} with the same type of file.`);
  const next = await newVersion(db, s, `${me.name} replaced ${old.name}`, me.id, [{ ...file, replaces: old.id }]);
  return queueRead(db, next, me.id);
});

/** Lets a reviewer change a number in a sample spreadsheet without leaving the browser. */
export async function editSheet(ctx: Ctx, documentId: string, edits: { sheet: string; cell: string; value: number }[]) {
  const [d] = await rows<{ name: string; kind: string; content: Buffer }>(pool(),
    "select d.name, d.kind, d.content from documents d join submissions s on s.id = d.submission_id where d.id = $1 and s.workspace_id = $2 and s.ref = $3", [documentId, ctx.workspaceId, ctx.ref]);
  if (!d || d.kind !== "xlsx") refuse("Only spreadsheets can be edited here.");
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(d.content as unknown as ArrayBuffer);
  let changed = 0;
  for (const e of edits) {
    const cell = book.getWorksheet(e.sheet)?.getCell(e.cell);
    if (!cell || typeof cell.value !== "number" || !(e.value >= 0)) refuse("Enter a number in each cell.");
    if (cell!.value !== e.value) { cell!.value = e.value; changed++; }
  }
  if (!changed) refuse("Change at least one number first.");
  return replaceDocument(ctx, documentId, { name: d.name, content: Buffer.from(await book.xlsx.writeBuffer()) });
}

export const prepareBrief = (ctx: Ctx, underwriterId: string) => change(ctx, "assistant", async (db, s, me): Promise<Work> => {
  mine(s, me);
  if (s.status !== "in_review") refuse("This file is not in review.");
  if (person(underwriterId)?.role !== "underwriter") refuse("Choose an underwriter.");
  if (!(await loadCore(db, s)).state.allConfirmed) refuse("Confirm every field first.");
  const run = await openRun(db, s, "triage", me.id);
  return async (client) => void (await execute(run, s, "triage", client, underwriterId));
});

const lastRunFailed = async (db: Db, s: Submission) =>
  (await rows<{ status: string }>(db, "select status from agent_runs where submission_id = $1 order by started_at desc limit 1", [s.id]))[0]?.status === "failed";

/** Needs a current brief, unless the agents just failed. Then the file can go on with the confirmed facts alone. */
export const handOff = (ctx: Ctx, underwriterId: string) => change(ctx, "assistant", async (db, s, me) => {
  mine(s, me);
  if (s.status !== "in_review") refuse("This file is not in review.");
  const { state } = await loadCore(db, s), rec = await latestRecommendation(db, s.id);
  if (!state.allConfirmed) refuse("Confirm every field first.");
  if (person(underwriterId)?.role !== "underwriter") refuse("Choose an underwriter.");
  const brief = rec?.basis_hash === state.basisHash && rec.for_user_id === underwriterId ? rec : null;
  if (!brief && !(await lastRunFailed(db, s))) refuse("Prepare the brief for this underwriter first.");
  await db.query("update submissions set status = 'with_underwriter', underwriter_id = $2, ready_at = coalesce(ready_at, now()), return_question = null where id = $1", [s.id, underwriterId]);
  const data = Object.fromEntries(state.fields.map((f) => [f.label, f.confirmation!.value]));
  await db.query(`insert into policy_records (submission_id, policy_ref, status, data) values ($1,$2,'Draft',$3)
    on conflict (submission_id) do update set data = excluded.data, status = 'Draft', updated_at = now()`, [s.id, s.ref.replace("TF", "PS"), data]);
  await event(db, s, me.id, "handed_off", `${me.name} handed version ${s.version} to ${nameOf(underwriterId)} and saved a draft in the policy system.${brief ? "" : " There is no agent brief because the agent run failed."}`, { recommendation_id: brief?.id ?? null });
});

const atDesk = (s: Submission, me: Person) => {
  if (closed(s)) refuse("This file is already decided.");
  if (s.status !== "with_underwriter" || s.underwriter_id !== me.id) refuse(s.status === "with_underwriter" ? `This file is with ${nameOf(s.underwriter_id)}.` : "This file is still with the assistant.");
};

export const returnToAssistant = (ctx: Ctx, question: string) => change(ctx, "underwriter", async (db, s, me) => {
  atDesk(s, me);
  if (question.trim().length < 10) refuse("Ask a specific question so the assistant knows what to check.");
  await db.query("update submissions set status = 'in_review', underwriter_id = null, return_question = $2 where id = $1", [s.id, question.trim()]);
  await event(db, s, me.id, "returned", `${me.name} returned the file to ${nameOf(s.assistant_id)}: ${question.trim()}`);
});

/** Redoes the brief for the underwriter who has the file, for example after a failed run on a referral. */
export const refreshBrief = (ctx: Ctx) => change(ctx, "underwriter", async (db, s, me): Promise<Work> => {
  atDesk(s, me);
  const run = await openRun(db, s, "triage", me.id);
  return async (client) => void (await execute(run, s, "triage", client, me.id));
});

export const decide = (ctx: Ctx, d: { action: string; reason: string; confirmed: boolean; referTo?: string; recommendationId: string }) =>
  change(ctx, "underwriter", async (db, s, me): Promise<Work | void> => {
    atDesk(s, me);
    const { state, documents, facts, confirmations } = await loadCore(db, s), latest = await latestRecommendation(db, s.id);
    const rec = latest?.basis_hash === state.basisHash && latest.for_user_id === me.id ? latest : null;
    const action = (["quote", "decline", "refer"] as const).find((a) => a === d.action) ?? refuse("Choose quote, decline or refer.");
    if (rec ? rec.id !== d.recommendationId : d.recommendationId || !(await lastRunFailed(db, s))) refuse("The brief is out of date. Reload the file before deciding.");
    if (!state.allConfirmed || state.exposure === null) refuse("Every field has to be confirmed first.");
    if (action === "quote" && state.exposure! > me.limit) refuse(`${usd(state.exposure!)} is above your ${usd(me.limit)} limit, so you cannot quote this file.`);
    const to = action === "refer" ? (higherAuthority(me.limit).find((p) => p.id === d.referTo) ?? refuse("Choose someone with higher authority.")) : null;
    if (d.reason.trim().length < 10) refuse("Give your reason in a sentence. It becomes part of the record.");
    if (!d.confirmed) refuse("Tick the box to confirm this is your decision.");

    const [run] = rec ? await rows<{ model: string; prompt_version: string }>(db, "select model, prompt_version from agent_runs where id = $1", [rec.run_id]) : [];
    const snapshot = {
      submission: { ref: s.ref, subject: s.subject, broker: `${s.broker_name}, ${s.broker_firm}`, received_at: s.received_at, version: s.version },
      decided_by: { name: me.name, title: me.title, limit: me.limit },
      documents, facts, fields: state.fields, confirmations, exposure: state.exposure,
      recommendation: rec && { ...rec, model: run.model, prompt_version: run.prompt_version }, guide: RULESET,
    };
    const [made] = await rows<{ id: string }>(db,
      "insert into decisions (submission_id, version, recommendation_id, action, agrees, reason, actor_id, refer_to, snapshot) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id",
      [s.id, s.version, rec?.id ?? null, action, rec ? action === rec.action : null, d.reason.trim(), me.id, to?.id ?? null, JSON.stringify(snapshot)]);
    await db.query("update submissions set status = $2, underwriter_id = $3 where id = $1",
      [s.id, action === "quote" ? "quote_intent" : action === "decline" ? "declined" : "with_underwriter", to?.id ?? me.id]);
    await db.query("update policy_records set status = $2, updated_at = now() where submission_id = $1", [s.id, action === "quote" ? "Quote in progress" : action === "decline" ? "Declined" : `Referred to ${to!.name}`]);
    await event(db, s, me.id, "decided", action === "refer" ? `${me.name} referred the file to ${to!.name}.` : `${me.name} decided: ${ACTION_LABEL[action].toLowerCase()}.`,
      { decision_id: made.id, agrees: rec ? action === rec.action : null, suggested: rec?.action ?? null, snapshot_sha256: sha(JSON.stringify(snapshot)) });
    if (!to) return;
    const run2 = await openRun(db, s, "triage", me.id);
    return async (client) => void (await execute(run2, s, "triage", client, to.id));
  });

export const sendDecision = (ctx: Ctx, m: { subject: string; body: string }) => change(ctx, "underwriter", async (db, s, me) => {
  if (!closed(s) || s.underwriter_id !== me.id) refuse("Only the underwriter who decided can send this.");
  if ((await rows(db, "select 1 from messages where submission_id = $1 and kind = 'decision'", [s.id])).length) refuse("The broker has already been told.");
  if (m.body.trim().length < 20) refuse("Write the message first.");
  await db.query("insert into messages (submission_id, direction, kind, subject, body, actor_id, version) values ($1,'out','decision',$2,$3,$4,$5)", [s.id, m.subject.trim(), m.body.trim(), me.id, s.version]);
  await db.query("update submissions set first_response_at = coalesce(first_response_at, now()) where id = $1", [s.id]);
  await event(db, s, me.id, "decision_sent", `${me.name} told ${s.broker_name} the outcome.`, { subject: m.subject.trim() });
});

export async function newSubmission(workspaceId: string, actorId: string, i: { subject: string; broker: string; firm: string; email: string; files: { name: string; content: Buffer }[] }) {
  if (person(actorId)?.role !== "assistant") refuse("Only an underwriting assistant can add a submission.");
  if (!i.subject.trim() || !i.broker.trim() || !i.firm.trim() || i.email.trim().length < 10) refuse("Fill in the broker, the subject and the email text.");
  if (i.files.length > 6) refuse("Add up to six files.");
  for (const f of i.files) await checkUpload(f.name, f.content);
  return tx(async (db) => {
    await db.query("select 1 from workspaces where id = $1 for update", [workspaceId]);
    const [{ n }] = await rows<{ n: number }>(db, "select count(*)::int as n from submissions where workspace_id = $1", [workspaceId]);
    if (n >= 30) refuse("This demo workspace is full. Reset it to start again.");
    const s = await createSubmission(db, workspaceId, { ref: `TF-${1042 + n}`, subject: i.subject.trim(), broker: i.broker.trim(), firm: i.firm.trim(), receivedAt: new Date(),
      files: [{ name: "broker-email.txt", content: Buffer.from(i.email.trim()) }, ...i.files] });
    return s.ref;
  });
}
export { findSubmission };
