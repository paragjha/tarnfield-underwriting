import { Button } from "@heigin/ui";
import type { Metadata } from "next";
import { Geist } from "next/font/google";
import Link from "next/link";
import { Nav, PersonSwitch } from "@/components/client";
import { PEOPLE } from "@/lib/people";
import { session } from "@/lib/session";
import { resetDemo } from "./actions";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist" });

export const metadata: Metadata = { title: { default: "Tarnfield submissions", template: "%s | Tarnfield submissions" }, description: "Submission intake and underwriting triage for Tarnfield Commercial Insurance.", robots: { index: false, follow: false } };

export default async function Layout({ children }: { children: React.ReactNode }) {
  const { me } = await session();
  const links = [{ href: "/", label: "Submissions" }, ...(me.role === "assistant" ? [{ href: "/new", label: "Add submission" }] : []), { href: "/guide", label: "Guide" }];
  return (
    <html lang="en" className={geist.variable}>
      <body>
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:bg-surface focus:p-2">Skip to content</a>
        <header className="border-b border-border bg-surface">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2 md:px-8">
            <Link href="/" className="flex items-center gap-2 text-xl font-medium tracking-tight"><span aria-hidden className="grid size-6 place-items-center rounded-md bg-accent text-sm text-on-accent">T</span>Tarnfield</Link>
            <Nav links={links} />
            <div className="ml-auto flex flex-wrap items-center gap-3">
              <PersonSwitch people={PEOPLE.map(({ id, name, title }) => ({ id, name, title }))} current={me.id} />
              <form action={resetDemo}><Button type="submit" variant="ghost">Reset demo</Button></form>
            </div>
          </div>
        </header>
        <main id="main" className="mx-auto max-w-7xl px-4 py-6 md:px-8">{children}</main>
        <footer className="mx-auto max-w-7xl px-4 pb-8 text-md text-muted md:px-8">Tarnfield, its brokers, its rules and every document here are invented. No message leaves this demo.</footer>
      </body>
    </html>
  );
}
