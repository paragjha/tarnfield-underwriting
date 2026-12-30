import Link from "next/link";
import { notFound } from "next/navigation";
import { FileHeader } from "@/components/file-header";
import { Chip } from "@/components/ui";
import { when } from "@/lib/format";
import { nameOf } from "@/lib/people";
import { ACTION_LABEL } from "@/lib/rules";
import { session } from "@/lib/session";
import { loadFile } from "@/lib/store";

export const metadata = { title: "Record" };
export default async function Page({ params }: { params: Promise<{ ref: string }> }) {
  const file = await loadFile((await session()).workspaceId, (await params).ref);
  if (!file) notFound();
  const base = `/submissions/${file.sub.ref}`;
  return (
    <>
      <FileHeader file={file} tab="record" />
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <section><div className="flex flex-wrap items-baseline justify-between gap-3"><h2 className="panel-title">Timeline</h2><a className="link" href={`/api/record/${file.sub.ref}`}>Download full record (JSON)</a></div>
          <ol className="mt-3 border-l-2 border-line">{file.events.map((e) => (
            <li key={e.id} className="relative pb-5 pl-6"><span aria-hidden className={`absolute top-2 -left-[7px] size-3 rounded-full ${e.type === "decided" ? "bg-brand" : e.type.endsWith("failed") ? "bg-brick" : "bg-[#9fb3b2]"}`} />
              <p>{e.detail.text}</p>{typeof e.detail.reason === "string" && <p className="text-body">Reason: {e.detail.reason}</p>}<p className="hint">{when(e.at)}, {nameOf(e.actor_id)}, version {e.version}{typeof e.detail.decision_id === "string" && <>. <Link className="link" href={`${base}/record/${e.detail.decision_id}`}>See what they saw</Link></>}</p></li>))}</ol>
        </section>
        <aside className="space-y-5">
          <section className="panel"><h2 className="panel-title">Decisions</h2>{!file.decisions.length && <p className="mt-1 text-body">Nobody has decided yet.</p>}
            <ul className="divide-y divide-line">{file.decisions.map((d) => <li key={d.id} className="py-3"><p className="flex flex-wrap items-center gap-2 font-semibold">{ACTION_LABEL[d.action]}{d.refer_to && ` to ${nameOf(d.refer_to)}`} {d.agrees === null && <Chip>No agent suggestion</Chip>}{d.agrees === false && <Chip tone="warn">Differs from suggestion</Chip>}</p><p>{d.reason}</p><p className="hint">{nameOf(d.actor_id)}, {when(d.created_at)}</p><Link className="link text-sm" href={`${base}/record/${d.id}`}>See the record as it stood</Link></li>)}</ul></section>
          <section className="panel"><h2 className="panel-title">Versions</h2><ul className="divide-y divide-line">{file.versions.map((v) => <li key={v.n} className="py-2"><b className="font-semibold">Version {v.n}.</b> {v.reason}<p className="hint">{when(v.created_at)}</p></li>)}</ul></section>
        </aside>
      </div>
    </>
  );
}
