import { pool, rows } from "@/lib/db";
import { session } from "@/lib/session";

const TYPE: Record<string, string> = { pdf: "application/pdf", email: "text/plain; charset=utf-8", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, { workspaceId } = await session();
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const [d] = await rows<{ name: string; kind: string; content: Buffer }>(pool(), "select d.name, d.kind, d.content from documents d join submissions s on s.id = d.submission_id where d.id = $1 and s.workspace_id = $2", [id, workspaceId]);
  if (!d) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(d.content), { headers: { "content-type": TYPE[d.kind], "content-disposition": `${d.kind === "xlsx" ? "attachment" : "inline"}; filename="${d.name}"`, "x-content-type-options": "nosniff", "cache-control": "private, no-store" } });
}
