import Link from "next/link";
import { notFound } from "next/navigation";
import { when } from "@/lib/format";
import { session } from "@/lib/session";
import { loadFile } from "@/lib/store";

export const metadata = { title: "Policy system stand-in" };
export default async function Page({ params }: { params: Promise<{ ref: string }> }) {
  const f = await loadFile((await session()).workspaceId, (await params).ref);
  if (!f?.policy) notFound();
  return (
    <div className="max-w-2xl"><p className="rounded-lg bg-wash p-3 text-sm">Stand-in for Tarnfield's policy system. It shows what this product would write there.</p>
      <h1 className="mt-5 font-serif text-3xl">{f.policy.policy_ref}</h1><p className="text-body">{f.policy.status}, updated {when(f.policy.updated_at)}</p>
      <dl className="mt-4 divide-y divide-line border-y border-line">{Object.entries(f.policy.data as Record<string, string>).map(([k, v]) => <div key={k} className="grid gap-1 py-3 sm:grid-cols-[14rem_1fr]"><dt className="text-body">{k}</dt><dd className="font-semibold">{v}</dd></div>)}</dl>
      <p className="mt-5"><Link className="link" href={`/submissions/${f.sub.ref}`}>Back to {f.sub.ref}</Link></p></div>
  );
}
