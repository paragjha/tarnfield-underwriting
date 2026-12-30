import { AgentStatus, Input, NativeSelect, Textarea } from "@heigin/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import * as act from "@/app/actions";
import { ActionForm, DecisionForm } from "@/components/client";
import { FileHeader, titleOf } from "@/components/file-header";
import { SourcePreview } from "@/components/source";
import { Chip, handingOver, Rules, Source } from "@/components/ui";
import { MONEY, type FieldState } from "@/lib/file-state";
import { day, lower, usd, when } from "@/lib/format";
import { higherAuthority, nameOf, PEOPLE } from "@/lib/people";
import { ACTION_LABEL, OPERATIONS } from "@/lib/rules";
import { SAMPLES } from "@/lib/samples";
import { session } from "@/lib/session";
import { loadFile, type File } from "@/lib/store";

export const maxDuration = 300;
export async function generateMetadata({ params }: { params: Promise<{ ref: string }> }) { return { title: (await params).ref }; }

type At = { ref: string; lock: number };
const DOING: Record<string, string> = { read_page: "Reading a page", read_sheet: "Reading a spreadsheet", record_facts: "Recording facts and checking them against the source", finish_intake: "Checking nothing was missed", get_file: "Comparing the documents", classify_operations: "Matching operations to the guide", evaluate_rules: "Applying the guide", draft_broker_request: "Drafting a broker request", submit_brief: "Writing the brief" };

function RunStatus({ file, at, canAct }: { file: File; at: At; canAct: boolean }) {
  const live = file.live, last = file.runs[0];
  if (live) {
    const step = live.steps.at(-1);
    return <div className="note"><AgentStatus status={!step ? "thinking" : /^(read|get)_/.test(step.tool) ? "searching" : /^(record|draft|submit)_/.test(step.tool) ? "writing" : "thinking"} label={live.agent === "intake" ? "Intake agent is reading the documents" : "Triage agent is preparing the brief"} />
      <p className="mt-1.5 text-md text-muted">{step ? DOING[step.tool] ?? step.tool : "Starting"}. {live.steps.length} {live.steps.length === 1 ? "step" : "steps"} so far. You can leave this page and come back.</p></div>;
  }
  if (handingOver(last)) return <div className="note"><AgentStatus label="Triage agent is preparing the brief" /></div>;
  if (last?.status !== "failed") return null;
  return <div className="note-bad"><b className="font-medium text-danger-ink">The {last.agent} agent did not finish.</b><p className="mb-3">{last.error} Nothing it wrote is used. {canAct ? "Try again, or enter the values yourself from the documents." : ""}</p>
    {canAct && <ActionForm action={act.startRead} at={at} submit="Try again" pending="Starting" quiet />}</div>;
}

function Brief({ file, base }: { file: File; base: string }) {
  const r = file.recommendation;
  if (!r) return null;
  const doc = (id: string) => file.documents.find((d) => d.id === id)?.name;
  return (
    <section className="panel" aria-labelledby="brief">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="brief" className="hint">Agent suggestion{r.for_user_id ? ` for ${nameOf(r.for_user_id)}` : ""}: <b className="font-medium text-ink">{ACTION_LABEL[r.action]}</b></h2>
        {!file.current && <Chip tone="warn">Out of date</Chip>}
      </div>
      <p className="mt-2 text-3xl font-medium">{r.brief.headline}</p>
      <p className="mt-2">{r.brief.summary}</p>
      {!!r.brief.points.length && <ul className="mt-3 space-y-2">{r.brief.points.map((p, i) => {
        const facts = p.fact_ids.flatMap((id) => file.facts.find((f) => f.id === id) ?? []);
        return <li key={i} className="flex gap-2"><span aria-hidden className="text-muted">•</span><span>{p.text} {facts.map((f, j) => <span key={f.id}>{j > 0 && "; "}<Source base={base} fact={f} doc={doc(f.documentId)} /></span>)}</span></li>;
      })}</ul>}
      {!!r.brief.uncertainties.length && <div className="mt-4 note-warn"><h3 className="font-medium text-warning">Still uncertain</h3><ul className="mt-1 list-disc space-y-1 pl-5">{r.brief.uncertainties.map((u, i) => <li key={i}>{u}</li>)}</ul></div>}
      <details className="mt-4" open={!!r.for_user_id}><summary className="font-medium">Guide checks, version {r.ruleset_version}</summary>
        <p className="mt-2 text-md"><b className="font-medium">Operations read as {OPERATIONS[r.brief.operations_class].toLowerCase()}.</b> {r.brief.operations_reason}</p><Rules results={r.rules} /></details>
    </section>
  );
}

function Typed({ f, file, at }: { f: FieldState; file: File; at: At }) {
  return (
    <details className="mt-1"><summary className="link w-fit text-md">{f.state === "missing" ? "Enter it from a document" : "Use a different value"}</summary>
      <ActionForm action={act.confirmField} at={at} submit="Save value" quiet className="mt-3 rounded-md bg-sidebar p-4">
        <input type="hidden" name="field" value={f.key} /><input type="hidden" name="choice" value="typed" />
        <div className="mb-3 grid gap-3 sm:grid-cols-2">
          <label className="text-md font-medium">{f.key === "effective_date" ? "Date (YYYY-MM-DD)" : MONEY.includes(f.key) ? "Amount in dollars" : "Value"}<Input name="typed" required className="mt-1" /></label>
          <label className="text-md font-medium">Document<NativeSelect name="source" required defaultValue="" className="mt-1"><option value="" disabled>Choose a document</option>{file.documents.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</NativeSelect></label>
        </div>
        <label className="mb-3 block text-md font-medium">Why this value is right<Input name="reason" required className="mt-1" /></label>
      </ActionForm>
    </details>
  );
}

function Field({ f, file, base, at, editable }: { f: FieldState; file: File; base: string; at: At; editable: boolean }) {
  const doc = (id: string) => file.documents.find((d) => d.id === id)?.name;
  const sources = (i: number) => f.candidates[i].factIds.map((id) => file.facts.find((x) => x.id === id)!)
    .filter((x, n, all) => all.findIndex((y) => y.documentId === x.documentId && y.page === x.page && (x.page !== null || y.cell === x.cell)) === n)
    .map((x, n) => <span key={x.id}>{n > 0 && ", "}<Source base={base} fact={x} doc={doc(x.documentId)} /></span>);
  const show = (v: string) => (f.key === "effective_date" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? day(v) : v);
  const [tone, word] = ({ confirmed: ["good", "Confirmed"], agreed: ["plain", "Agrees"], conflict: ["warn", "Conflict"], missing: ["warn", "Missing"] } as const)[f.state];
  return (
    <li className="grid gap-x-5 py-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
      <div className="flex items-start justify-between gap-3 sm:block"><h3 className="font-medium">{f.label}</h3><Chip tone={tone}>{word}</Chip></div>
      <div className={f.state === "conflict" && editable ? "sm:col-span-2" : ""}>
      {f.confirmation && <p>{show(f.confirmation.value)} <span className="hint">Checked by {nameOf(f.confirmation.actorId)}.{f.confirmation.reason && ` ${f.confirmation.reason}`}</span></p>}
      {f.state === "conflict" && editable ? (
        <ActionForm action={act.confirmField} at={at} submit="Confirm this value" className="mt-3 note-warn">
          <input type="hidden" name="field" value={f.key} />
          <fieldset className="space-y-2"><legend className="mb-2">{f.problem}{f.key === "total_insured_value" && f.candidates.some((c) => c.amount! > 5e6) && f.candidates.some((c) => c.amount! <= 5e6) && " They fall on different sides of the $5M quote limit."}</legend>
            {f.candidates.map((c, i) => <label key={i} className="flex cursor-pointer flex-wrap items-center gap-x-2 rounded-md bg-white px-3 py-2"><input type="radio" name="choice" value={i} required className="accent-accent" /><b className="font-medium">{show(c.value)}</b><span className="text-md">{sources(i)}{c.summed && " added up"}</span></label>)}
          </fieldset>
          <label className="my-3 block text-md font-medium">Why this value is right<Input name="reason" required className="mt-1" /></label>
        </ActionForm>
      ) : f.candidates.length > 0 && (
        <ul className="space-y-1">{f.candidates.map((c, i) => <li key={i} className={f.confirmation && c.value !== f.confirmation.value ? "text-muted" : ""}>{(!f.confirmation || f.candidates.length > 1) && <span className="mr-2">{show(c.value)}</span>}<span className="text-md">{sources(i)}{c.summed && " added up"}</span></li>)}</ul>
      )}
      {f.state === "missing" && <p className="text-warning">{f.problem}</p>}
      {editable && <Typed f={f} file={file} at={at} />}
      </div>
    </li>
  );
}

function Exposure({ file, base }: { file: File; base: string }) {
  const { losses, locations, exposure } = file.state;
  if (!locations.length && !losses.length) return null;
  const doc = (id: string) => file.documents.find((d) => d.id === id)?.name;
  const table = (title: string, list: typeof losses) => !!list.length && (
    <div><h2 className="panel-title">{title}</h2><table className="mt-2 w-full"><tbody>{list.map((l) => <tr key={l.id} className="border-t border-border align-top"><td className="py-2 pr-3">{l.label ?? l.value}<div><Source base={base} fact={l} doc={doc(l.documentId)} /></div></td><td className="py-2 text-right font-medium tabular-nums">{usd(l.amount!)}</td></tr>)}</tbody></table></div>
  );
  return <section className="panel">{exposure !== null && <p className="mb-4"><span className="hint">{file.state.fields.find((f) => f.key === "total_insured_value")!.confirmation ? "Confirmed insured value" : "Insured value, not confirmed yet"}</span><b className="block text-5xl font-medium tabular-nums">{usd(exposure)}</b></p>}
    <div className="grid gap-6 sm:grid-cols-2">{table("Locations", locations)}{table("Prior losses", losses)}</div></section>;
}

export default async function Page({ params, searchParams }: { params: Promise<{ ref: string }>; searchParams: Promise<{ src?: string; doc?: string; uw?: string }> }) {
  const { workspaceId, me } = await session();
  const file = await loadFile(workspaceId, (await params).ref);
  if (!file) notFound();
  const { sub, state, recommendation: rec, current } = file;
  const live = !!file.live || handingOver(file.runs[0]);
  const q = await searchParams, base = `/submissions/${sub.ref}`, at = { ref: sub.ref, lock: sub.lock };

  const failed = !live && file.runs[0]?.status === "failed";
  const read = failed || file.documents.some((d) => d.type);
  const owner = me.role === "assistant" && sub.assistant_id === me.id;
  const reviewing = owner && sub.status === "in_review" && !live;
  const desk = me.role === "underwriter" && sub.status === "with_underwriter" && sub.underwriter_id === me.id;
  const closed = sub.status === "quote_intent" || sub.status === "declined";
  const agreed = state.fields.filter((f) => f.state === "agreed").length;
  const order = { conflict: 0, missing: 1, agreed: 2, confirmed: 3 };
  const fields = me.role === "assistant" ? [...state.fields].sort((a, b) => order[a.state] - order[b.state]) : state.fields;
  const request = file.messages.filter((m) => m.kind === "request").at(-1), told = file.messages.find((m) => m.kind === "decision");
  const decision = file.decisions.at(-1);
  const mineNow = rec && current && rec.for_user_id === me.id ? rec : null;
  const ready = state.allConfirmed && current && rec?.for_user_id;
  const sample = SAMPLES.find((s) => s.key === sub.sample_key);

  const tivFact = file.facts.find((f) => f.id === state.fields.find((f) => f.key === "total_insured_value")!.candidates.at(-1)?.factIds[0]);
  const fact = file.facts.find((f) => f.id === q.src) ?? (file.documents.some((d) => d.id === q.doc) ? undefined : tivFact);
  const docId = fact?.documentId ?? file.documents.find((d) => d.id === q.doc)?.id ?? file.documents[0].id;

  return (
    <>
      <FileHeader file={file} tab="file" />
      <div className="grid items-start gap-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,27rem)]">
        <div className="space-y-5">
          {sub.return_question && <div className="note-warn"><b className="font-medium text-warning">The underwriter returned this file</b><p>{sub.return_question}</p></div>}
          <RunStatus file={file} at={at} canAct={reviewing} />

          {me.role === "assistant" && !owner && !closed && (
            <section className="panel"><h2 className="panel-title">{sub.assistant_id ? `${nameOf(sub.assistant_id)} is working on this file` : "Nobody has claimed this file"}</h2><p className="mb-4 text-muted">Claiming it makes you responsible for the next action until an underwriter has it.</p>
              <ActionForm action={act.claim} at={at} submit={sub.assistant_id ? "Take over" : "Claim file"} pending="Claiming" quiet={!!sub.assistant_id} /></section>
          )}
          {reviewing && !read && (
            <section className="panel"><h2 className="panel-title">Start the first read</h2><p className="mb-4 text-muted">The intake agent reads all {file.documents.length} documents and records facts with their sources. The triage agent then checks for gaps and applies the guide. It usually takes a minute or two.</p>
              <ActionForm action={act.startRead} at={at} submit="Run the agents" pending="Starting" /></section>
          )}
          {me.role !== "assistant" && sub.status !== "with_underwriter" && !closed && <p className="note">This file is with {sub.assistant_id ? nameOf(sub.assistant_id) : "the assistants"}. An underwriter can decide once it is handed off.</p>}
          {me.role === "underwriter" && sub.status === "with_underwriter" && !desk && <p className="note">This file is with {nameOf(sub.underwriter_id)} for a decision.</p>}

          {closed && decision && (
            <section className="panel"><h2 className="panel-title">{decision.action === "quote" ? "Intent to quote recorded" : "Declined"} by {nameOf(decision.actor_id)}</h2><p className="mt-1">{decision.reason}</p>
              <p className="mt-3 flex flex-wrap gap-4"><Link className="link" href={`${base}/record/${decision.id}`}>See the record as it stood</Link>{file.policy && <Link className="link" href={`/policy/${sub.ref}`}>Open {file.policy.policy_ref} in the policy system</Link>}</p></section>
          )}
          {closed && decision && !told && me.id === sub.underwriter_id && (
            <section className="panel"><h2 className="panel-title">Tell the broker</h2><p className="mb-4 text-muted">Your decision is recorded. The broker does not know until you send this.</p>
              <ActionForm action={act.sendDecision} at={at} submit="Send to broker" pending="Sending">
                <label className="label" htmlFor="ds">Subject</label><Input id="ds" name="subject" required className="mb-3" defaultValue={`${titleOf(file)}, ${sub.ref}`} />
                <label className="label" htmlFor="db">Message</label><Textarea id="db" name="body" rows={8} required className="mb-4" defaultValue={`Hi ${sub.broker_name.split(" ")[0]},\n\n${decision.action === "quote" ? `We would like to quote ${titleOf(file).replace(/\.$/, "")}. Pricing is under way and we will send terms separately. This message is not an offer of cover.` : `Thank you for sending us ${titleOf(file).replace(/\.$/, "")}. We are not able to offer terms because this risk is outside what we currently write.`}\n\n${me.name}\nTarnfield Commercial Insurance`} />
              </ActionForm></section>
          )}
          {told && <p className="note">{nameOf(told.actor_id)} told {sub.broker_name} the outcome on {when(told.created_at)}.</p>}

          {me.role !== "assistant" && <><Exposure file={file} base={base} /><Brief file={file} base={base} /></>}

          {desk && !live && !mineNow && (
            <section className="panel"><h2 className="panel-title">There is no brief for your limit yet</h2><p className="mb-4 text-muted">{failed ? "The agent run failed. Try it again, or decide from the confirmed facts. The record will show there was no suggestion." : "The last one was written for a different limit or an earlier version."}</p><ActionForm action={act.refreshBrief} at={at} submit="Prepare brief" pending="Starting" quiet={failed} /></section>
          )}
          {desk && !live && (mineNow || failed) && (
            <>
              <section className="panel"><h2 className="panel-title">Your decision</h2>
                <p className="mb-4 text-muted">Confirmed exposure is {usd(state.exposure!)}. Your limit is {usd(me.limit)}.</p>
                <DecisionForm action={act.decide} at={at} recommendation={mineNow?.id ?? ""} suggested={mineNow?.action ?? ""} referOptions={higherAuthority(me.limit).map(({ id, name, title }) => ({ id, name, title }))}
                  quoteBlocked={state.exposure! > me.limit ? `${usd(state.exposure!)} is above your ${usd(me.limit)} limit.` : null} />
              </section>
              <details className="panel"><summary className="font-medium">Return to {nameOf(sub.assistant_id)} with a question</summary>
                <ActionForm action={act.returnToAssistant} at={at} submit="Return file" pending="Returning" quiet className="mt-4"><label className="label" htmlFor="question">What do you need to know?</label><Textarea id="question" name="question" required minLength={10} rows={2} className="mb-3" /></ActionForm></details>
            </>
          )}

          {read && (
            <section className="panel" aria-labelledby="facts">
              <div className="flex flex-wrap items-center justify-between gap-3"><h2 id="facts" className="panel-title">{me.role === "assistant" && !closed ? "Facts to check" : "Confirmed facts"}</h2><span className="hint">{state.fields.filter((f) => f.confirmation).length} of {state.fields.length} confirmed</span></div>
              <ul className="divide-y divide-border">{fields.map((f) => <Field key={f.key + f.hash + f.state} f={f} file={file} base={base} at={at} editable={reviewing} />)}</ul>
              {reviewing && agreed > 0 && <div className="border-t border-border pt-4"><ActionForm action={act.confirmAgreed} at={at} submit={agreed === 1 ? "Confirm the field that agrees" : `Confirm the ${agreed} fields that agree`} pending="Confirming" quiet={state.problems.length > 0} /><p className="hint mt-2">Open the sources first. Your name goes on each one.</p></div>}
            </section>
          )}

          {reviewing && (rec || failed) && state.problems.length > 0 && (
            <section className="panel"><h2 className="panel-title">Ask the broker</h2><p className="mb-4 text-muted">{rec?.broker_request ? "One message covering every gap, drafted by the triage agent. Edit it before you send it." : "The agents have no draft for this. Write one message that covers every gap."}</p>
              <ActionForm action={act.sendRequest} at={at} submit="Send request" pending="Sending">
                <label className="label" htmlFor="rs">Subject</label><Input id="rs" name="subject" required className="mb-3" defaultValue={rec?.broker_request?.subject ?? `Re: ${sub.subject}`} />
                <label className="label" htmlFor="rb">Message</label><Textarea key={rec?.id} id="rb" name="body" required rows={12} className="mb-4" defaultValue={rec?.broker_request?.body ?? ""} />
              </ActionForm></section>
          )}
          {request && sub.status === "waiting_broker" && (
            <section className="panel"><h2 className="panel-title">Waiting for {sub.broker_name}</h2><p className="hint">Sent by {nameOf(request.actor_id)}, {when(request.created_at)}</p>
              <blockquote className="mt-3 rounded-md bg-sidebar p-4 whitespace-pre-wrap">{request.body}</blockquote>
              {owner && <ActionForm action={act.receiveReply} at={at} submit="Receive reply and run the agents" pending="Receiving" className="mt-5 border-t border-border pt-5">
                <h3 className="font-medium">Simulated inbox</h3><p className="hint mb-3">Stands in for the shared mailbox. Write what the broker says back and attach a file if they send one.</p>
                <label className="label" htmlFor="reply">Reply from {sub.broker_name}</label><Textarea id="reply" name="body" required rows={6} className="mb-3" defaultValue={file.messages.some((m) => m.kind === "reply") ? "" : sample?.reply} />
                <label className="label" htmlFor="rf">Attachment (optional)</label><input id="rf" type="file" name="file" accept=".pdf,.xlsx" className="mb-4 block w-full text-md" />
              </ActionForm>}</section>
          )}

          {reviewing && state.allConfirmed && (
            <section className="panel"><h2 className="panel-title">Hand off to an underwriter</h2>
              {ready ? (
                <><p className="mb-4 mt-1">The brief is ready for {nameOf(rec.for_user_id)}. Handing off locks these facts and saves a draft in the policy system.</p>
                  <ActionForm action={act.handOff} at={at} submit={`Hand off to ${nameOf(rec.for_user_id)}`} pending="Handing off"><input type="hidden" name="underwriter" value={rec.for_user_id!} /></ActionForm></>
              ) : <p className="mt-1">Every field is confirmed. Choose who will decide, and the triage agent will write the brief against their limit.</p>}
              <ActionForm action={act.prepareBrief} at={at} submit={ready ? "Prepare again" : "Prepare brief"} pending="Starting" quiet={!!ready} className="mt-4">
                <label className="label" htmlFor="uw">Underwriter</label><NativeSelect id="uw" name="underwriter" defaultValue={rec?.for_user_id ?? "alex"} className="mb-4">{PEOPLE.filter((p) => p.role === "underwriter").map((p) => <option key={p.id} value={p.id}>{p.name}, {lower(p.title)}</option>)}</NativeSelect>
              </ActionForm>
              {failed && !ready && (
                <ActionForm action={act.handOff} at={at} submit="Hand off without a brief" pending="Handing off" quiet className="mt-5 border-t border-border pt-4">
                  <p className="mb-3 text-muted">The last agent run failed. The underwriter can decide from the facts you confirmed, and the record will show there was no suggestion.</p>
                  <label className="label" htmlFor="uw2">Underwriter</label><NativeSelect id="uw2" name="underwriter" defaultValue="alex" className="mb-4">{PEOPLE.filter((p) => p.role === "underwriter").map((p) => <option key={p.id} value={p.id}>{p.name}, {lower(p.title)}</option>)}</NativeSelect>
                </ActionForm>
              )}
            </section>
          )}
          {me.role === "assistant" && <Brief file={file} base={base} />}
          {me.role === "assistant" && <Exposure file={file} base={base} />}
        </div>

        <aside id="source" className="scroll-mt-4 space-y-5 lg:sticky lg:top-4" aria-label="Documents">
          <div className="panel"><SourcePreview key={docId} documentId={docId} fact={fact} siblings={file.facts.filter((f) => f.documentId === docId)} edit={reviewing ? at : undefined} /></div>
          <div className="panel"><h2 className="font-medium">Documents in version {sub.version}</h2>
            <ul className="mt-2 divide-y divide-border">{file.documents.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><Link className={d.id === docId ? "font-medium" : "link"} href={`${base}?doc=${d.id}#source`} scroll={false}>{d.name}</Link>
                {d.unreadable ? <Chip tone="warn">Unreadable</Chip> : <span className="hint">{d.type ? d.type.replace("_", " ") : "Not read"}{d.addedIn > 1 && `, added in version ${d.addedIn}`}</span>}</li>))}</ul></div>
        </aside>
      </div>
    </>
  );
}
