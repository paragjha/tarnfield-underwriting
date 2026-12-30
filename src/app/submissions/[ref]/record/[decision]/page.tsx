import Link from "next/link";
import { notFound } from "next/navigation";
import { at, Chip, Rules } from "@/components/ui";
import type { Confirmation, Doc, Fact, FieldState } from "@/lib/file-state";
import { usd, when } from "@/lib/format";
import { nameOf } from "@/lib/people";
import { ACTION_LABEL, OPERATIONS } from "@/lib/rules";
import { session } from "@/lib/session";
import { loadFile, type Recommendation } from "@/lib/store";

export const metadata = { title: "Decision record" };
type Snapshot = { submission: { version: number; broker: string }; decided_by: { name: string; title: string; limit: number }; documents: Doc[]; facts: Fact[]; fields: FieldState[]; confirmations: Confirmation[]; exposure: number; recommendation: (Recommendation & { model: string; prompt_version: string }) | null };

/** Rendered only from the snapshot saved with the decision, so later corrections cannot change it. */
export default async function Page({ params }: { params: Promise<{ ref: string; decision: string }> }) {
  const p = await params, file = await loadFile((await session()).workspaceId, p.ref);
  const d = file?.decisions.find((x) => x.id === p.decision);
  if (!file || !d) notFound();
  const s: Snapshot = d.snapshot, r = s.recommendation, base = `/submissions/${file.sub.ref}`;
  const doc = (id: string) => s.documents.find((x) => x.id === id);
  const later = file.events.filter((e) => +new Date(e.at) > +new Date(d.created_at) && e.type !== "decided");
  return (
    <article className="max-w-4xl">
      <p className="hint"><Link href="/" className="hover:underline">Submissions</Link> / <Link href={base} className="hover:underline">{file.sub.ref}</Link> / <Link href={`${base}/record`} className="hover:underline">Record</Link></p>
      <h1 className="mt-1 font-serif text-3xl">{ACTION_LABEL[d.action]}{d.refer_to && ` to ${nameOf(d.refer_to)}`}</h1>
      <p className="mt-2 rounded-lg bg-mint p-4">This is the file as {s.decided_by.name} saw it on {when(d.created_at)}, version {s.submission.version}. It is saved with the decision and does not change. {later.length > 0 && <Link className="link" href={`${base}/record`}>{later.length} later {later.length === 1 ? "event is" : "events are"} on the timeline.</Link>}</p>
      <div className="mt-6 space-y-5">
        <section className="panel"><h2 className="panel-title">Who decided and why</h2><p className="mt-2 text-lg">{d.reason}</p><p className="mt-2 text-body">{s.decided_by.name}, {s.decided_by.title}. Authority checked at {usd(s.decided_by.limit)} against {usd(s.exposure)} insured value.</p>
          <p className="mt-3">{!r ? <Chip>No agent suggestion</Chip> : d.agrees ? <Chip tone="good">Agrees with the suggestion</Chip> : <Chip tone="warn">Differs from the suggestion: {ACTION_LABEL[r.action]}</Chip>}</p></section>
        {!r ? <section className="panel"><h2 className="panel-title">No agent suggestion</h2><p className="mt-1">The agent run failed, so {s.decided_by.name} decided from the confirmed facts below. The guide was not applied by the system, apart from the authority limit.</p></section> : <section className="panel"><h2 className="panel-title">What the agents suggested: {ACTION_LABEL[r.action]}</h2><p className="mt-2 font-semibold">{r.brief.headline}</p><p className="mt-1">{r.brief.summary}</p>
          {!!r.brief.uncertainties.length && <><h3 className="mt-3 font-semibold">Uncertainties shown</h3><ul className="list-disc pl-5">{r.brief.uncertainties.map((u, i) => <li key={i}>{u}</li>)}</ul></>}
          <h3 className="mt-4 font-semibold">Guide version {r.ruleset_version}</h3><p className="text-sm">Operations read as {OPERATIONS[r.brief.operations_class].toLowerCase()}. {r.brief.operations_reason}</p><Rules results={r.rules} /><p className="hint mt-2">Model {r.model}, prompts {r.prompt_version}, run {r.run_id}</p></section>}
        <section className="panel"><h2 className="panel-title">Information used</h2><ul className="divide-y divide-line">{s.fields.map((f) => (
          <li key={f.key} className="py-3"><b className="font-semibold">{f.label}:</b> {f.confirmation?.value}<p className="hint">Checked by {nameOf(f.confirmation?.actorId)}{f.confirmation && `, ${when(f.confirmation.createdAt)}`}.{f.confirmation?.reason && ` ${f.confirmation.reason}`}</p>
            <ul className="mt-1 text-sm">{f.candidates.map((c, i) => <li key={i}>{c.value} from {c.factIds.map((id) => s.facts.find((x) => x.id === id)!).map((x) => `${doc(x.documentId)?.name}, ${at(x)}`).join("; ")}</li>)}</ul></li>))}</ul></section>
        <section className="panel"><h2 className="panel-title">Original documents</h2><ul className="divide-y divide-line">{s.documents.map((x) => <li key={x.id} className="py-2"><a className="link" href={`/api/documents/${x.id}`} target="_blank" rel="noreferrer">{x.name}</a><p className="hint font-mono break-all">SHA-256 {x.sha256}</p></li>)}</ul></section>
      </div>
    </article>
  );
}
