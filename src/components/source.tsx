import { Input } from "@heigin/ui";
import type { ReactNode } from "react";
import { editSheet, replaceDocument } from "@/app/actions";
import { pool, rows } from "@/lib/db";
import { parseDocument } from "@/lib/evidence";
import type { Fact } from "@/lib/file-state";
import { ActionForm } from "./client";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function mark(page: string, excerpt?: string): ReactNode {
  if (!excerpt) return page;
  const m = new RegExp(excerpt.trim().split(/\s+/).map(escape).join("\\s+").replace(/['\u2018\u2019]/g, "['\u2018\u2019]"), "i").exec(page);
  if (!m) return page;
  return <>{page.slice(0, m.index)}<mark id="hit" className="rounded bg-cite px-0.5 text-ink">{m[0]}</mark>{page.slice(m.index + m[0].length)}</>;
}

/** Shows the document itself with the cited words or cells marked. */
export async function SourcePreview({ documentId, fact, siblings, edit }: { documentId: string; fact?: Fact; siblings: Fact[]; edit?: { ref: string; lock: number } }) {
  const [doc] = await rows<{ name: string; kind: string; content: Buffer }>(pool(), "select name, kind, content from documents where id = $1", [documentId]);
  const parsed = await parseDocument(doc.kind, doc.content).catch(() => null);
  const cited = new Set((fact?.field === "location_value" ? siblings.filter((s) => s.field === "location_value") : fact ? [fact] : []).map((f) => `${f.sheet}!${f.cell}`));
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="font-medium">{doc.name}</h2>
        <a className="link text-md" href={`/api/documents/${documentId}${fact?.page ? `#page=${fact.page}` : ""}`} target="_blank" rel="noreferrer">Open original</a></div>
      {!parsed ? <p className="mt-3 text-muted">This file could not be opened. Open the original to check it by eye.</p> : parsed.kind === "text" ? (
        <div className="mt-3 max-h-[28rem] overflow-auto rounded-md bg-sidebar p-4 text-md">
          {parsed.pages.map((p, i) => (
            <section key={i} className="mb-4 last:mb-0">{parsed.pages.length > 1 && <h3 className="mb-1 font-medium text-muted">Page {i + 1}</h3>}
              {p.trim() ? <p className="whitespace-pre-wrap">{mark(p, !fact || fact.page === i + 1 ? fact?.excerpt : undefined)}</p> : <p className="text-warning">This page is an image with no text, so the agents could not read it. Open the original to check it by eye.</p>}
            </section>
          ))}
        </div>
      ) : (
        <>
          {parsed.sheets.map((s) => {
            const cols = [...new Set(s.rows.flat().map((c) => c.cell.replace(/\d+/, "")))].sort((a, b) => a.length - b.length || a.localeCompare(b));
            return (
              <div key={s.name} className="mt-3 max-h-[28rem] overflow-auto rounded-md border border-border">
                <table className="w-full text-md"><caption className="bg-sidebar px-2 py-1 text-left font-medium text-muted">Sheet: {s.name}</caption>
                  <thead><tr className="bg-sidebar text-left text-muted"><th className="w-8" />{cols.map((c) => <th key={c} className="px-2 font-mono font-normal">{c}</th>)}</tr></thead>
                  <tbody>{s.rows.map((r, i) => {
                    const n = r[0]?.cell.replace(/\D+/, "");
                    return <tr key={i} className="border-t border-border"><th className="bg-sidebar px-2 font-mono font-normal text-muted">{n}</th>
                      {cols.map((c) => { const x = r.find((y) => y.cell === c + n); return <td key={c} className={`px-2 py-1 ${x?.number != null ? "whitespace-nowrap tabular-nums" : ""} ${cited.has(`${s.name}!${c}${n}`) ? "bg-cite font-medium" : ""}`}>{x?.number !== null && x && x.number >= 10_000 ? x.number.toLocaleString("en-US") : x?.text}</td>; })}</tr>;
                  })}</tbody></table>
              </div>
            );
          })}
          {edit && (
            <details className="mt-3"><summary className="link text-md">Change a number and run the agents again</summary>
              <ActionForm action={editSheet} at={edit} submit="Save as new version and run" pending="Saving" className="mt-3 rounded-md bg-sidebar p-4">
                <input type="hidden" name="document" value={documentId} />
                <div className="mb-4 grid gap-3 sm:grid-cols-2">
                  {parsed.sheets.flatMap((s) => s.rows.flat().filter((c) => c.number !== null && c.number >= 10_000).map((c) => (
                    <label key={s.name + c.cell} className="text-md font-medium">{s.name}, {c.cell}<Input className="mt-1" name={`cell:${s.name}!${c.cell}`} defaultValue={c.number!} inputMode="numeric" /></label>
                  )))}
                </div>
              </ActionForm>
            </details>
          )}
        </>
      )}
      {edit && doc.kind !== "email" && (
        <details className="mt-2"><summary className="link text-md">Replace this file</summary>
          <ActionForm action={replaceDocument} at={edit} submit="Upload and run" pending="Uploading" className="mt-3 rounded-md bg-sidebar p-4">
            <input type="hidden" name="document" value={documentId} />
            <label className="label" htmlFor="replacement">New file (PDF or XLSX, up to 3.5 MB)</label><input id="replacement" type="file" name="file" accept=".pdf,.xlsx" required className="mb-4 block w-full text-md" />
          </ActionForm>
        </details>
      )}
    </div>
  );
}
