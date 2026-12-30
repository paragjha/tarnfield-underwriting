import { lower, usd } from "@/lib/format";
import { PEOPLE } from "@/lib/people";
import { OPERATIONS, RULESET } from "@/lib/rules";

export const metadata = { title: "Guide" };
export default function Page() {
  return (
    <div className="max-w-3xl space-y-8">
      <section><h1 className="font-serif text-3xl">Underwriting guide, version {RULESET.version}</h1><p className="mt-1 text-body">{RULESET.note} The rules run in code. The model reads documents and writes drafts.</p>
        <dl className="mt-4 divide-y divide-line border-y border-line">{RULESET.rules.map((r) => <div key={r.id} className="grid gap-1 py-3 sm:grid-cols-[9rem_1fr]"><dt className="font-semibold"><span className="font-mono text-sm">{r.id}</span> {r.name}</dt><dd>{r.text}</dd></div>)}</dl></section>
      <section><h2 className="panel-title">Operations classes</h2><ul className="mt-2 list-disc pl-5">{Object.values(OPERATIONS).map((o) => <li key={o}>{o}</li>)}</ul></section>
      <section><h2 className="panel-title">People and authority</h2><p className="text-body">A stand-in for single sign-on. Switch person at the top of the page.</p>
        <ul className="mt-2 divide-y divide-line border-y border-line">{PEOPLE.map((p) => <li key={p.id} className="flex justify-between gap-4 py-2"><span><b className="font-semibold">{p.name}</b>, {lower(p.title)}</span><span>{p.limit ? `Can quote up to ${usd(p.limit)}` : "Cannot decide"}</span></li>)}</ul></section>
    </div>
  );
}
