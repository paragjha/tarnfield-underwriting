import Link from "next/link";
import { Chip, STATUS } from "./ui";
import { Watch } from "./client";
import { age, when, workingHours } from "@/lib/format";
import { nameOf } from "@/lib/people";
import type { File } from "@/lib/store";

export const titleOf = (f: File) => {
  const x = f.state.fields[0];
  return x.confirmation?.value ?? x.candidates[0]?.value ?? f.sub.subject;
};

export function FileHeader({ file, tab }: { file: File; tab: "file" | "agents" | "record" }) {
  const { sub } = file, base = `/submissions/${sub.ref}`, [label, tone] = STATUS[sub.status];
  const tabs = [["file", "File", base], ["agents", "Agent activity", `${base}/agents`], ["record", "Record", `${base}/record`]] as const;
  const open = !["quote_intent", "declined"].includes(sub.status);
  const wait = (label: string, end: Date | null) => <div><dt className="hint">{label}</dt><dd className="font-semibold">{end || open ? age(workingHours(sub.received_at, end ?? new Date())) : "Not told yet"}{!end && open && ", still waiting"}</dd></div>;
  return (
    <header className="mb-6">
      {file.live && <Watch />}
      <p className="hint"><Link href="/" className="hover:underline">Submissions</Link> / {sub.ref}</p>
      <div className="mt-1 flex flex-wrap items-center gap-3"><h1 className="font-serif text-3xl">{titleOf(file)}</h1><Chip tone={tone}>{label}</Chip></div>
      <dl className="mt-4 flex flex-wrap gap-x-10 gap-y-3">
        <div><dt className="hint">Broker</dt><dd className="font-semibold">{sub.broker_name}, {sub.broker_firm}</dd></div>
        <div><dt className="hint">Received</dt><dd className="font-semibold">{when(sub.received_at)}</dd></div>
        {wait("First response to broker", sub.first_response_at)}
        {wait("Ready for underwriter", sub.ready_at)}
        <div><dt className="hint">Assistant</dt><dd className="font-semibold">{nameOf(sub.assistant_id)}</dd></div>
        <div><dt className="hint">Underwriter</dt><dd className="font-semibold">{nameOf(sub.underwriter_id)}</dd></div>
      </dl>
      <nav aria-label="File" className="mt-5 flex gap-6 border-b border-line">
        {tabs.map(([k, name, href]) => <Link key={k} href={href} aria-current={k === tab ? "page" : undefined} className={`-mb-px border-b-2 py-2 ${k === tab ? "border-brand font-semibold" : "border-transparent text-body hover:text-ink"}`}>{name}</Link>)}
      </nav>
    </header>
  );
}
