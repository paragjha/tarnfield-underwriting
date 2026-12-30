import Link from "next/link";
import { Watch } from "@/components/client";
import { Chip, STATUS } from "@/components/ui";
import { pool, rows } from "@/lib/db";
import { age, day, workingHours } from "@/lib/format";
import { nameOf } from "@/lib/people";
import { session } from "@/lib/session";
import type { Recommendation, Submission } from "@/lib/store";

type Row = Submission & { insured: string | null; starts: string | null; rec: Recommendation | null; run_status: string | null; run_error: string | null };

function blocker(r: Row): string {
  if (r.status === "quote_intent" || r.status === "declined") return "Nothing, decided";
  if (r.run_status === "running") return "Agents are reading the file";
  if (r.status === "received") return "Not read yet";
  if (r.status === "waiting_broker") return `Waiting for ${r.broker_name} to reply`;
  if (r.status === "in_review" && r.return_question) return `Underwriter asks: ${r.return_question}`;
  if (r.run_status === "failed") return r.run_error ?? "The agents could not finish";
  if (!r.rec) return "Not read yet";
  if (r.status === "in_review") return r.rec.action === "needs_info" ? r.rec.rules[0].detail : "Evidence agrees. Confirm it and hand off";
  return r.rec.brief.headline;
}

export default async function Queue({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { workspaceId, me } = await session();
  const all = await rows<Row>(pool(), `
    select s.*, to_jsonb(r) as rec, a.status as run_status, a.error as run_error,
      coalesce((select value from confirmations c where c.submission_id = s.id and c.field = 'insured_name' order by created_at desc limit 1), fact.insured) as insured,
      coalesce((select value from confirmations c where c.submission_id = s.id and c.field = 'effective_date' order by created_at desc limit 1), fact.starts) as starts
    from submissions s
    left join lateral (select * from recommendations where submission_id = s.id order by created_at desc limit 1) r on true
    left join lateral (select status, error from agent_runs where submission_id = s.id order by started_at desc limit 1) a on true
    left join lateral (select min(f.value) filter (where f.field = 'insured_name') as insured, min(f.value) filter (where f.field = 'effective_date') as starts
      from facts f join agent_runs x on x.id = f.run_id and x.status = 'completed' where x.submission_id = s.id) fact on true
    where s.workspace_id = $1 order by s.received_at`, [workspaceId]);

  const isClosed = (r: Row) => r.status === "quote_intent" || r.status === "declined";
  const views: Record<string, { name: string; test: (r: Row) => boolean; empty: string }> = {
    unanswered: { name: "Unanswered", test: (r) => !isClosed(r) && !r.first_response_at, empty: "Every broker has had a first response." },
    mine: { name: "My work", test: (r) => !isClosed(r) && (me.role === "assistant" ? r.assistant_id === me.id && r.status !== "with_underwriter" : r.status === "with_underwriter" && r.underwriter_id === me.id), empty: me.role === "assistant" ? "You have no open files. Claim one from Unanswered." : "Nothing is waiting for your decision." },
    waiting: { name: "Waiting on broker", test: (r) => r.status === "waiting_broker", empty: "No open broker requests." },
    ready: { name: "With underwriters", test: (r) => r.status === "with_underwriter", empty: "No files are with underwriters." },
    closed: { name: "Decided", test: isClosed, empty: "No decisions yet." },
    all: { name: "All", test: () => true, empty: "No submissions." },
  };
  const wanted = (await searchParams).view;
  const view = wanted && wanted in views ? wanted : me.role === "underwriter" ? "mine" : me.role === "compliance" ? "all" : "unanswered";
  const list = all.filter(views[view].test);

  return (
    <>
      {all.some((r) => r.run_status === "running") && <Watch />}
      <h1 className="font-serif text-3xl">Submissions</h1>
      <p className="mt-1 text-body">Oldest first. The clock runs from arrival until the broker hears something useful.</p>
      <nav aria-label="Views" className="mt-5 flex flex-wrap gap-x-6 gap-y-1 border-b border-line">
        {Object.entries(views).map(([k, v]) => (
          <Link key={k} href={`/?view=${k}`} aria-current={k === view ? "page" : undefined}
            className={`-mb-px border-b-2 py-2 ${k === view ? "border-brand font-semibold" : "border-transparent text-body hover:text-ink"}`}>{v.name} <span className="text-body">{all.filter(v.test).length}</span></Link>
        ))}
      </nav>
      {!list.length ? <p className="py-10 text-body">{views[view].empty}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[60rem] text-left">
            <thead className="text-sm text-body"><tr className="border-b border-line [&_th]:py-2 [&_th]:pr-4 [&_th]:font-semibold"><th>Submission</th><th>What is holding it up</th><th>Broker waiting</th><th>Starts</th><th>Owner</th><th>Status</th></tr></thead>
            <tbody>
              {list.map((r) => {
                const [label, tone] = STATUS[r.status];
                return (
                  <tr key={r.id} className="border-b border-line align-top hover:bg-wash [&_td]:py-3.5 [&_td]:pr-4">
                    <td className="max-w-72"><Link href={`/submissions/${r.ref}`} className="font-semibold hover:underline">{r.insured ?? r.subject}</Link><div className="hint">{r.ref}, {r.broker_firm}</div></td>
                    <td className="max-w-md">{blocker(r)}</td>
                    <td className="whitespace-nowrap">{r.first_response_at ? <span className="text-body">Answered</span> : isClosed(r) ? <span className="font-semibold text-rust">Not told yet</span> : age(workingHours(r.received_at))}</td>
                    <td className="whitespace-nowrap">{r.starts && /^\d{4}-/.test(r.starts) ? day(r.starts) : <span className="text-body">Not read</span>}</td>
                    <td className="whitespace-nowrap">{r.status === "received" ? <span className="text-body">Unclaimed</span> : nameOf(["with_underwriter", "quote_intent", "declined"].includes(r.status) ? r.underwriter_id : r.assistant_id)}</td>
                    <td><Chip tone={tone}>{label}</Chip></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
