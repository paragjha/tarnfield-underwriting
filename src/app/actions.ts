"use server";

import { getVercelOidcToken } from "@vercel/oidc";
import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { gateway, type Client } from "@/lib/agents";
import type { FieldKey } from "@/lib/file-state";
import { person } from "@/lib/people";
import { session } from "@/lib/session";
import * as w from "@/lib/workflow";

export type Result = { error?: string; ok?: number };
const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const ctx = async (f: FormData): Promise<w.Ctx> => {
  const { workspaceId, me } = await session();
  return { workspaceId, actorId: me.id, ref: text(f, "ref"), lock: Number(text(f, "lock")) };
};
const files = async (f: FormData, k: string) =>
  Promise.all((f.getAll(k) as File[]).filter((x) => x instanceof File && x.size > 0).map(async (x) => ({ name: x.name.replace(/[^\w. ()-]/g, "_").slice(-80), content: Buffer.from(await x.arrayBuffer()) })));

async function attempt(fn: () => Promise<unknown>): Promise<Result> {
  try {
    await fn();
  } catch (e) {
    if (!(e instanceof w.Refused)) { console.error(e); return { error: "That did not save. Try again in a moment." }; }
    refresh();
    return { error: e.message };
  }
  refresh();
  return { ok: Date.now() };
}
/** Signs in to the model first, then changes the file, then lets the agents work after the response is sent. */
async function withAgents(fn: () => Promise<((c: Client) => Promise<void>) | void>) {
  return attempt(async () => {
    const client = gateway(await getVercelOidcToken());
    const work = await fn();
    if (work) after(() => work(client));
  });
}

export const claim = async (_: Result, f: FormData) => attempt(async () => w.claim(await ctx(f)));
export const startRead = async (_: Result, f: FormData) => withAgents(async () => w.startRead(await ctx(f)));
export const confirmField = async (_: Result, f: FormData) => attempt(async () => w.confirmField(await ctx(f), {
  field: text(f, "field") as FieldKey, choice: text(f, "choice"), typed: text(f, "typed"), sourceDocumentId: text(f, "source"), reason: text(f, "reason"),
}));
export const confirmAgreed = async (_: Result, f: FormData) => attempt(async () => w.confirmAgreed(await ctx(f)));
export const sendRequest = async (_: Result, f: FormData) => attempt(async () => w.sendRequest(await ctx(f), { subject: text(f, "subject"), body: text(f, "body") }));
export const receiveReply = async (_: Result, f: FormData) => withAgents(async () => {
  const [file] = await files(f, "file");
  if (file) await w.checkUpload(file.name, file.content);
  return w.receiveReply(await ctx(f), text(f, "body"), file);
});
export const replaceDocument = async (_: Result, f: FormData) => withAgents(async () => {
  const [file] = await files(f, "file");
  if (!file) throw new w.Refused("Choose a file first.");
  await w.checkUpload(file.name, file.content);
  return w.replaceDocument(await ctx(f), text(f, "document"), file);
});
export const editSheet = async (_: Result, f: FormData) => withAgents(async () =>
  w.editSheet(await ctx(f), text(f, "document"), [...f.entries()].filter(([k]) => k.startsWith("cell:")).map(([k, v]) => {
    const at = k.slice(5), i = at.lastIndexOf("!");
    return { sheet: at.slice(0, i), cell: at.slice(i + 1), value: String(v).trim() ? Number(String(v).replace(/[$,\s]/g, "")) : NaN };
  })));
export const prepareBrief = async (_: Result, f: FormData) => withAgents(async () => w.prepareBrief(await ctx(f), text(f, "underwriter")));
export const handOff = async (_: Result, f: FormData) => attempt(async () => w.handOff(await ctx(f), text(f, "underwriter")));
export const returnToAssistant = async (_: Result, f: FormData) => attempt(async () => w.returnToAssistant(await ctx(f), text(f, "question")));
export const refreshBrief = async (_: Result, f: FormData) => withAgents(async () => w.refreshBrief(await ctx(f)));
export const decide = async (_: Result, f: FormData) => withAgents(async () => w.decide(await ctx(f), {
  action: text(f, "action"), reason: text(f, "reason"), confirmed: f.get("confirmed") === "on", referTo: text(f, "refer_to"), recommendationId: text(f, "recommendation"),
}));
export const sendDecision = async (_: Result, f: FormData) => attempt(async () => w.sendDecision(await ctx(f), { subject: text(f, "subject"), body: text(f, "body") }));

export async function newSubmission(_: Result, f: FormData): Promise<Result> {
  let ref = "";
  const { workspaceId, me } = await session();
  const added = await files(f, "files");
  const r = await attempt(async () => {
    ref = await w.newSubmission(workspaceId, me.id, { subject: text(f, "subject"), broker: text(f, "broker"), firm: text(f, "firm"), email: text(f, "email"), files: added });
  });
  if (r.error) return r;
  redirect(`/submissions/${ref}`);
}

export async function switchPerson(f: FormData) {
  const p = person(text(f, "person"));
  if (p) (await cookies()).set("tf_user", p.id, { httpOnly: true, sameSite: "lax", path: "/" });
  refresh();
}
/** Records are append-only, so a reset opens a new workspace and leaves the old one untouched. */
export async function resetDemo() {
  (await cookies()).set("tf_ws", crypto.randomUUID(), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 30, path: "/" });
  redirect("/");
}
