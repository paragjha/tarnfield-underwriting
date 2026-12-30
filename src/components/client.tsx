"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, type ReactNode } from "react";
import type { Result } from "@/app/actions";
import { switchPerson } from "@/app/actions";
import { lower } from "@/lib/format";

type Action = (prev: Result, form: FormData) => Promise<Result>;

export function ActionForm({ action, at, submit, pending: busy = "Saving", quiet, children, className, disabled }: {
  action: Action; at?: { ref: string; lock: number }; submit: string; pending?: string; quiet?: boolean; children?: ReactNode; className?: string; disabled?: boolean;
}) {
  const [state, run, pending] = useActionState(action, {});
  return (
    <form action={run} className={className}>
      {at && <><input type="hidden" name="ref" value={at.ref} /><input type="hidden" name="lock" value={at.lock} /></>}
      {children}
      <button className={quiet ? "btn-quiet" : "btn"} disabled={pending || disabled}>{pending ? `${busy}...` : submit}</button>
      <p role="alert" className={state.error ? "mt-2 text-sm font-semibold text-brick" : "hidden"}>{state.error}</p>
    </form>
  );
}

export function DecisionForm({ action, at, recommendation, quoteBlocked, referOptions, suggested }: {
  action: Action; at: { ref: string; lock: number }; recommendation: string; quoteBlocked: string | null; referOptions: { id: string; name: string; title: string }[]; suggested: string;
}) {
  const [choice, setChoice] = useState("");
  const options = [
    { id: "quote", name: "Quote", text: "Record intent to quote. Pricing continues in the policy system.", blocked: quoteBlocked },
    { id: "decline", name: "Decline", text: "Record the grounds and prepare a reply to the broker.", blocked: null },
    { id: "refer", name: "Refer", text: "Pass the file to someone with higher authority for their own decision.", blocked: referOptions.length ? null : "Nobody in this demo has higher authority. Escalate outside the tool." },
  ];
  return (
    <ActionForm action={action} at={at} submit="Record decision" pending="Recording">
      <input type="hidden" name="recommendation" value={recommendation} />
      <fieldset className="grid gap-3 sm:grid-cols-3">
        <legend className="sr-only">Your decision</legend>
        {options.map((o) => (
          <label key={o.id} className={`rounded-md border p-3 ${o.blocked ? "border-line bg-wash" : choice === o.id ? "cursor-pointer border-brand bg-mint" : "cursor-pointer border-[#9fb3b2] hover:border-ink"}`}>
            <span className="flex items-center gap-2 font-semibold">
              <input type="radio" name="action" value={o.id} required disabled={!!o.blocked} checked={choice === o.id} onChange={() => setChoice(o.id)} className="accent-brand" />{o.name}
            </span>
            <span className={`mt-1 block text-sm ${o.blocked ? "font-semibold text-rust" : "text-body"}`}>{o.blocked ?? o.text}</span>
          </label>
        ))}
      </fieldset>
      {choice === "refer" && (
        <div className="mt-4"><label className="label" htmlFor="refer_to">Refer to</label>
          <select id="refer_to" name="refer_to" required defaultValue="" className="field"><option value="" disabled>Choose a person</option>{referOptions.map((p) => <option key={p.id} value={p.id}>{p.name}, {lower(p.title)}</option>)}</select></div>
      )}
      <div className="mt-4"><label className="label" htmlFor="reason">{choice && suggested && choice !== suggested ? "Your reason, including why you disagree with the suggestion" : "Your reason"}</label>
        <textarea id="reason" name="reason" required minLength={10} rows={3} className="field" /></div>
      <label className="my-4 flex items-start gap-2"><input type="checkbox" name="confirmed" required className="mt-1 accent-brand" /><span>This is my decision. I have checked the evidence I relied on.</span></label>
    </ActionForm>
  );
}

export function PersonSwitch({ people, current }: { people: { id: string; name: string; title: string }[]; current: string }) {
  return (
    <form action={switchPerson}>
      <label className="flex items-center gap-2 text-sm"><span className="text-[#b9cfcc]">Working as</span>
        <select key={current} name="person" defaultValue={current} onChange={(e) => e.currentTarget.form!.requestSubmit()} className="max-w-56 rounded-md border border-[#48666a] bg-ink px-2 py-1.5 font-semibold text-white">
          {people.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.title})</option>)}
        </select>
      </label>
    </form>
  );
}

export function Watch() {
  const router = useRouter();
  useEffect(() => { const t = setInterval(() => router.refresh(), 2500); return () => clearInterval(t); }, [router]);
  return null;
}
