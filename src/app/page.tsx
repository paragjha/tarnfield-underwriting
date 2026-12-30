import { EmptyState, PageHeader } from "@heigin/ui";
import Link from "next/link";
import { Watch } from "@/components/client";
import { Chip, handingOver, STATUS, TabLinks } from "@/components/ui";
import { pool, rows } from "@/lib/db";
import { age, day, workingHours } from "@/lib/format";
import { nameOf } from "@/lib/people";
import { session } from "@/lib/session";
import type { Recommendation, Submission } from "@/lib/store";

type Row = Submission & { insured: string | null; starts: string | null; rec: Recommendation | null; run_status: string | null; run_agent: string | null; run_finished: Date | null; run_error: string | null };

const busy = (r: Row) => r.run_status === "running" || handingOver({ agent: r.run_agent, status: r.run_status, finished_at: r.run_finished });

function blocker(r: Row): string {
  if (r.status === "quote_intent" || r.status === "declined") return "Nothing, decided";
  if (busy(r)) return "Agents are reading the file";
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
    select s.*, to_jsonb(r) as rec, a.status as run_status, a.agent as run_agent, a.finished_at as run_finished, a.error as run_error,
      coalesce((select value from confirmations c where c.submission_id = s.id and c.field = 'insured_name' order by created_at desc limit 1), fact.insured) as insured,
      coalesce((select value from confirmations c where c.submission_id = s.id and c.field = 'effective_date' order by created_at desc limit 1), fact.starts) as starts
    from submissions s
    left join lateral (select * from recommendations where submission_id = s.id order by created_at desc limit 1) r on true
    left join lateral (select status, error, agent, finished_at from agent_runs where submission_id = s.id order by started_at desc limit 1) a on true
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
      {all.some(busy) && <Watch />}
      <PageHeader title="Submissions" description="Oldest first. The clock runs from arrival until the broker hears something useful." />
      <TabLinks label="Views" tabs={Object.entries(views).map(([k, v]) => ({ name: v.name, href: `/?view=${k}`, count: all.filter(v.test).length, active: k === view }))} />
      {!list.length ? <EmptyState title={views[view].empty} /> : (
        <div className="mt-4 overflow-x-auto rounded-lg border border-border bg-surface shadow-card">
          <table className="w-full min-w-[60rem] text-left">
            <thead className="bg-sidebar text-label text-muted"><tr className="[&_th]:px-4 [&_th]:py-2.5 [&_th]:font-medium"><th>Submission</th><th>What is holding it up</th><th>Broker waiting</th><th>Starts</th><th>Owner</th><th>Status</th></tr></thead>
            <tbody>
              {list.map((r) => {
                const [label, tone] = STATUS[r.status];
                return (
                  <tr key={r.id} className="border-t border-border align-top text-md hover:bg-surface-hover [&_td]:px-4 [&_td]:py-3">
                    <td className="max-w-72"><Link href={`/submissions/${r.ref}`} className="font-medium hover:underline">{r.insured ?? r.subject}</Link><div className="hint">{r.ref}, {r.broker_firm}</div></td>
                    <td className="max-w-md">{blocker(r)}</td>
                    <td className="whitespace-nowrap">{r.first_response_at ? <span className="text-muted">Answered</span> : isClosed(r) ? <span className="font-medium text-warning">Not told yet</span> : age(workingHours(r.received_at))}</td>
                    <td className="whitespace-nowrap">{r.starts && /^\d{4}-/.test(r.starts) ? day(r.starts) : <span className="text-muted">Not read</span>}</td>
                    <td className="whitespace-nowrap">{r.status === "received" ? <span className="text-muted">Unclaimed</span> : nameOf(["with_underwriter", "quote_intent", "declined"].includes(r.status) ? r.underwriter_id : r.assistant_id)}</td>
                    <td><Chip tone={tone} dot>{label}</Chip></td>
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
