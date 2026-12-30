import Link from "next/link";
import type { ReactNode } from "react";
import type { Fact } from "@/lib/file-state";
import type { RuleResult } from "@/lib/rules";
import { RULESET } from "@/lib/rules";
import type { Submission } from "@/lib/store";

const TONE = { good: "bg-mint text-brand-dark", warn: "bg-amber text-rust", bad: "bg-rose text-brick", plain: "bg-wash text-body" };
export const Chip = ({ tone = "plain", children }: { tone?: keyof typeof TONE; children: ReactNode }) => (
  <span className={`inline-block rounded px-2 py-0.5 text-sm font-semibold whitespace-nowrap ${TONE[tone]}`}>{children}</span>
);
export const STATUS: Record<Submission["status"], [string, keyof typeof TONE]> = {
  received: ["New", "plain"], in_review: ["In review", "warn"], waiting_broker: ["Waiting on broker", "plain"],
  with_underwriter: ["With underwriter", "good"], quote_intent: ["Quote in progress", "good"], declined: ["Declined", "plain"],
};
export const at = (f: Pick<Fact, "cell" | "sheet" | "page">) => (f.cell ? `cell ${f.cell}` : `p. ${f.page}`);

export const Source = ({ base, fact, doc }: { base: string; fact: Fact; doc?: string }) => (
  <Link className="link text-sm" href={`${base}?src=${fact.id}#source`} scroll={false}>{doc}, {at(fact)}</Link>
);

export function Rules({ results }: { results: RuleResult[] }) {
  return (
    <ol className="divide-y divide-line">
      {results.map((r) => (
        <li key={r.id} className={`flex gap-3 py-2 ${r.outcome === "not_reached" ? "text-body" : ""}`}>
          <span className="w-10 shrink-0 font-mono text-sm font-bold">{r.id}</span>
          <span className="grow"><b className="font-semibold">{RULESET.rules.find((x) => x.id === r.id)?.name}.</b> {r.detail}</span>
          <span className="shrink-0"><Chip tone={r.outcome === "applies" ? (r.id === "Q01" ? "good" : "warn") : "plain"}>{r.outcome === "applies" ? "Applies" : r.outcome === "clear" ? "Clear" : "Not reached"}</Chip></span>
        </li>
      ))}
    </ol>
  );
}
