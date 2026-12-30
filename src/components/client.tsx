"use client";

import { Button, NativeSelect, Textarea } from "@heigin/ui";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useActionState, useEffect, useState, useTransition, type ReactNode } from "react";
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
      <Button type="submit" variant={quiet ? "secondary" : "primary"} loading={pending} disabled={disabled}>{pending ? `${busy}...` : submit}</Button>
      <p role="alert" className={state.error ? "mt-2 text-md font-medium text-danger-ink" : "hidden"}>{state.error}</p>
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
          <label key={o.id} className={`rounded-md border p-3 ${o.blocked ? "border-border bg-sidebar" : choice === o.id ? "cursor-pointer border-accent bg-accent-soft-bg" : "cursor-pointer border-border-strong hover:border-ink"}`}>
            <span className="flex items-center gap-2 font-medium">
              <input type="radio" name="action" value={o.id} required disabled={!!o.blocked} checked={choice === o.id} onChange={() => setChoice(o.id)} className="accent-accent" />{o.name}
            </span>
            <span className={`mt-1 block text-md ${o.blocked ? "font-medium text-warning" : "text-muted"}`}>{o.blocked ?? o.text}</span>
          </label>
        ))}
      </fieldset>
      {choice === "refer" && (
        <div className="mt-4"><label className="label" htmlFor="refer_to">Refer to</label>
          <NativeSelect id="refer_to" name="refer_to" required defaultValue=""><option value="" disabled>Choose a person</option>{referOptions.map((p) => <option key={p.id} value={p.id}>{p.name}, {lower(p.title)}</option>)}</NativeSelect></div>
      )}
      <div className="mt-4"><label className="label" htmlFor="reason">{choice && suggested && choice !== suggested ? "Your reason, including why you disagree with the suggestion" : "Your reason"}</label>
        <Textarea id="reason" name="reason" required minLength={10} rows={3} /></div>
      <label className="my-4 flex items-start gap-2"><input type="checkbox" name="confirmed" required className="mt-1 accent-accent" /><span>This is my decision. I have checked the evidence I relied on.</span></label>
    </ActionForm>
  );
}

export function PersonSwitch({ people, current }: { people: { id: string; name: string; title: string }[]; current: string }) {
  return (
    <form action={switchPerson}>
      <label className="flex items-center gap-2 text-md"><span className="shrink-0 text-muted">Working as</span>
        <NativeSelect key={current} name="person" defaultValue={current} onChange={(e) => e.currentTarget.form!.requestSubmit()} className="max-w-80">
          {people.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.title})</option>)}
        </NativeSelect>
      </label>
    </form>
  );
}

export function Nav({ links }: { links: { href: string; label: string }[] }) {
  const path = usePathname();
  const active = (href: string) => (href === "/" ? path === "/" || path.startsWith("/submissions") : path.startsWith(href));
  return (
    <nav aria-label="Main" className="flex gap-1">
      {links.map((l) => <Link key={l.href} href={l.href} aria-current={active(l.href) ? "page" : undefined} className={`rounded-md px-2.5 py-1.5 text-md hover:bg-surface-hover ${active(l.href) ? "bg-accent-soft-bg font-medium" : "text-muted"}`}>{l.label}</Link>)}
    </nav>
  );
}

/** Refreshes while agents work. Waits for each refresh to land, because a new one cancels the last. */
export function Watch() {
  const router = useRouter(), [refreshing, start] = useTransition();
  useEffect(() => {
    if (refreshing) return;
    const t = setTimeout(() => start(() => router.refresh()), 2000);
    return () => clearTimeout(t);
  }, [refreshing, router]);
  return null;
}
