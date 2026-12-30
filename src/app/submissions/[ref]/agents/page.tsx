import { notFound } from "next/navigation";
import { FileHeader } from "@/components/file-header";
import { Chip } from "@/components/ui";
import { when } from "@/lib/format";
import { nameOf } from "@/lib/people";
import { session } from "@/lib/session";
import { loadFile } from "@/lib/store";

export const metadata = { title: "Agent activity" };
export default async function Page({ params }: { params: Promise<{ ref: string }> }) {
  const file = await loadFile((await session()).workspaceId, (await params).ref);
  if (!file) notFound();
  return (
    <>
      <FileHeader file={file} tab="agents" />
      <p className="mb-5 max-w-3xl text-muted">Every tool call the agents made, in order, with what they sent and what came back. A refused call means the checks caught something the source did not support.</p>
      {!file.runs.length && <p>The agents have not run on this file yet.</p>}
      <div className="space-y-6">
        {file.runs.map((r) => {
          const refused = r.steps.reduce((n, s) => n + (s.is_error ? 1 : (s.output?.results ?? []).filter((x: any) => x.refused).length), 0);
          return (
            <section key={r.id} className="panel">
              <div className="flex flex-wrap items-center gap-3"><h2 className="panel-title">{r.agent === "intake" ? "Intake agent" : "Triage agent"}, version {r.version}</h2>
                <Chip tone={r.status === "failed" ? "bad" : r.status === "completed" ? "good" : "plain"}>{r.status === "completed" ? "Finished" : r.status === "failed" ? "Failed" : "Running"}</Chip>{r.recorded && <Chip>Recorded run</Chip>}</div>
              <p className="hint mt-1">{when(r.started_at)}, started by {nameOf(r.started_by)}. {r.finished_at && `${Math.round((+r.finished_at - +r.started_at) / 1000)} seconds. `}Model {r.model}, prompts {r.prompt_version}.{r.usage && ` ${(r.usage.input + r.usage.cached).toLocaleString("en-US")} tokens in, ${r.usage.output.toLocaleString("en-US")} out.`} {refused > 0 && `${refused} refused.`}</p>
              {r.error && <p className="mt-2 font-medium text-danger-ink">{r.error}</p>}
              <ol className="mt-3 divide-y divide-border border-t border-border">{r.steps.map((s) => (
                <li key={s.seq}><details className="py-2"><summary className="cursor-pointer"><span className="mr-2 inline-block w-6 text-right text-muted tabular-nums">{s.seq}</span><code className="font-mono text-md font-medium">{s.tool}</code> {(s.is_error || s.output?.results?.some((x: any) => x.refused)) && <Chip tone="warn">Refused</Chip>}</summary>
                  <div className="mt-2 grid gap-3 md:grid-cols-2">{[["Sent", s.input], ["Returned", s.output]].map(([k, v]) => <div key={k as string}><h3 className="hint font-medium">{k as string}</h3><pre className="max-h-80 overflow-auto rounded-md bg-sidebar p-3 font-mono text-sm whitespace-pre-wrap">{JSON.stringify(v, null, 2)}</pre></div>)}</div></details></li>))}</ol>
            </section>
          );
        })}
      </div>
    </>
  );
}
