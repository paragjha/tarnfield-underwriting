import { Badge } from "@heigin/ui";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Fact } from "@/lib/file-state";
import type { RuleResult } from "@/lib/rules";
import { RULESET } from "@/lib/rules";
import type { Submission } from "@/lib/store";

const TONE = { good: "success", warn: "warning", bad: "danger", plain: "neutral" } as const;
export const Chip = ({ tone = "plain", dot, children }: { tone?: keyof typeof TONE; dot?: boolean; children: ReactNode }) => (
  <Badge tone={TONE[tone]} dot={dot}>{children}</Badge>
);
export const STATUS: Record<Submission["status"], [string, keyof typeof TONE]> = {
  received: ["New", "plain"], in_review: ["In review", "warn"], waiting_broker: ["Waiting on broker", "plain"],
  with_underwriter: ["With underwriter", "good"], quote_intent: ["Quote in progress", "good"], declined: ["Declined", "plain"],
};
/** Intake is done and triage has not started yet. For that moment nothing is running, but the page must keep watching. The time limit stops it if triage never starts. */
export const handingOver = (run?: { agent: string | null; status: string | null; finished_at: Date | null }) =>
  run?.agent === "intake" && run.status === "completed" && !!run.finished_at && Date.now() - +run.finished_at < 60_000;

/** Underlined tabs that are real links, so every view has its own address. */
export const TabLinks = ({ label, tabs }: { label: string; tabs: { href: string; name: string; count?: number; active: boolean }[] }) => (
  <nav aria-label={label} className="flex gap-5 overflow-x-auto border-b border-border">
    {tabs.map((t) => (
      <Link key={t.href} href={t.href} aria-current={t.active ? "page" : undefined} className={`flex shrink-0 items-center gap-1.5 border-b-2 py-2 text-nav ${t.active ? "border-ink font-medium" : "border-transparent text-muted hover:text-ink"}`}>
        {t.name}{t.count !== undefined && <span className="text-sm text-muted tabular-nums">{t.count}</span>}
      </Link>
    ))}
  </nav>
);
export const at = (f: Pick<Fact, "cell" | "sheet" | "page">) => (f.cell ? `cell ${f.cell}` : `p. ${f.page}`);

export const Source = ({ base, fact, doc }: { base: string; fact: Fact; doc?: string }) => (
  <Link className="link text-md" href={`${base}?src=${fact.id}#source`} scroll={false}>{doc}, {at(fact)}</Link>
);

export function Rules({ results }: { results: RuleResult[] }) {
  return (
    <ol className="divide-y divide-border">
      {results.map((r) => (
        <li key={r.id} className={`flex gap-3 py-2 ${r.outcome === "not_reached" ? "text-muted" : ""}`}>
          <span className="w-10 shrink-0 font-mono text-md font-bold">{r.id}</span>
          <span className="grow"><b className="font-medium">{RULESET.rules.find((x) => x.id === r.id)?.name}.</b> {r.detail}</span>
          <span className="shrink-0"><Chip tone={r.outcome === "applies" ? (r.id === "Q01" ? "good" : "warn") : "plain"}>{r.outcome === "applies" ? "Applies" : r.outcome === "clear" ? "Clear" : "Not reached"}</Chip></span>
        </li>
      ))}
    </ol>
  );
}
