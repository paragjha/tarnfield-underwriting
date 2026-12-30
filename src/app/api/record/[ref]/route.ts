import { session } from "@/lib/session";
import { loadFile } from "@/lib/store";

export async function GET(_: Request, { params }: { params: Promise<{ ref: string }> }) {
  const f = await loadFile((await session()).workspaceId, (await params).ref);
  if (!f) return new Response("Not found", { status: 404 });
  const { sub, versions, documents, facts, confirmations, recommendations, decisions, messages, events, runs } = f;
  return Response.json({ submission: sub, versions, documents, facts, confirmations, recommendations, decisions, messages, events, runs }, { headers: { "content-disposition": `attachment; filename="${sub.ref}-record.json"`, "cache-control": "private, no-store" } });
}
