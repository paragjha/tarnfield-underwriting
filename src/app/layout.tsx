import type { Metadata } from "next";
import Link from "next/link";
import { PersonSwitch } from "@/components/client";
import { PEOPLE } from "@/lib/people";
import { session } from "@/lib/session";
import { resetDemo } from "./actions";
import "./globals.css";

export const metadata: Metadata = { title: { default: "Tarnfield submissions", template: "%s | Tarnfield submissions" }, description: "Submission intake and underwriting triage for Tarnfield Commercial Insurance.", robots: { index: false, follow: false } };

export default async function Layout({ children }: { children: React.ReactNode }) {
  const { me } = await session();
  return (
    <html lang="en">
      <body>
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:bg-white focus:p-2">Skip to content</a>
        <header className="bg-ink text-white">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3">
            <Link href="/" className="font-serif text-xl">Tarnfield</Link>
            <nav aria-label="Main" className="flex gap-5 text-[#d6e6e3] [&_a:hover]:text-white [&_a:hover]:underline">
              <Link href="/">Submissions</Link>
              {me.role === "assistant" && <Link href="/new">Add submission</Link>}
              <Link href="/guide">Guide</Link>
            </nav>
            <div className="ml-auto flex flex-wrap items-center gap-4">
              <PersonSwitch people={PEOPLE.map(({ id, name, title }) => ({ id, name, title }))} current={me.id} />
              <form action={resetDemo}><button className="cursor-pointer text-sm text-[#d6e6e3] underline underline-offset-2 hover:text-white">Reset demo</button></form>
            </div>
          </div>
        </header>
        <main id="main" className="mx-auto max-w-7xl px-5 py-7">{children}</main>
        <footer className="mx-auto max-w-7xl px-5 pb-8 text-sm text-body">Tarnfield, its brokers, its rules and every document here are invented. No message leaves this demo.</footer>
      </body>
    </html>
  );
}
