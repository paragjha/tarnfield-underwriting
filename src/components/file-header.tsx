import Link from "next/link";
import { Chip, handingOver, STATUS, TabLinks } from "./ui";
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
  const wait = (label: string, end: Date | null) => <div><dt className="hint">{label}</dt><dd className="font-medium">{end || open ? age(workingHours(sub.received_at, end ?? new Date())) : "Not told yet"}{!end && open && ", still waiting"}</dd></div>;
  return (
    <header className="mb-6">
      {(file.live || handingOver(file.runs[0])) && <Watch />}
      <p className="hint"><Link href="/" className="hover:underline">Submissions</Link> / {sub.ref}</p>
      <div className="mt-1 flex flex-wrap items-center gap-3"><h1 className="title">{titleOf(file)}</h1><Chip tone={tone} dot>{label}</Chip></div>
      <dl className="mt-4 flex flex-wrap gap-x-10 gap-y-3">
        <div><dt className="hint">Broker</dt><dd className="font-medium">{sub.broker_name}, {sub.broker_firm}</dd></div>
        <div><dt className="hint">Received</dt><dd className="font-medium">{when(sub.received_at)}</dd></div>
        {wait("First response to broker", sub.first_response_at)}
        {wait("Ready for underwriter", sub.ready_at)}
        <div><dt className="hint">Assistant</dt><dd className="font-medium">{nameOf(sub.assistant_id)}</dd></div>
        <div><dt className="hint">Underwriter</dt><dd className="font-medium">{nameOf(sub.underwriter_id)}</dd></div>
      </dl>
      <div className="mt-5"><TabLinks label="File" tabs={tabs.map(([k, name, href]) => ({ name, href, active: k === tab }))} /></div>
    </header>
  );
}
