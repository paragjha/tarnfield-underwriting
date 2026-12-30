import { createHash } from "node:crypto";
import { amountsIn, datesIn } from "./evidence";
import { usd } from "./format";

// Everything here is plain code over recorded facts. No model output decides what conflicts or what is missing.
export type DocType = "application" | "schedule" | "loss_run" | "cover_note" | "broker_reply" | "other";
export type Doc = { id: string; name: string; kind: "email" | "pdf" | "xlsx"; sha256: string; type: DocType | null; unreadable: string | null; replaces: string | null; addedIn: number };
export type Fact = {
  id: string; documentId: string; field: string; value: string; amount: number | null; label: string | null;
  page: number | null; sheet: string | null; cell: string | null; excerpt: string;
};
export type Confirmation = { id: string; field: string; value: string; amount: number | null; reason: string | null; actorId: string; sourceDocumentId: string | null; candidatesHash: string; createdAt: string };

export const FIELDS = [
  { key: "insured_name", label: "Insured" },
  { key: "effective_date", label: "Requested start" },
  { key: "operations", label: "Operations" },
  { key: "total_insured_value", label: "Total insured value" },
  { key: "liability_limit", label: "Liability limit per occurrence" },
  { key: "loss_history", label: "Loss history" },
] as const;
export type FieldKey = (typeof FIELDS)[number]["key"];
export const MONEY: FieldKey[] = ["total_insured_value", "liability_limit"];

export type Candidate = { value: string; amount: number | null; factIds: string[]; documentIds: string[]; summed: boolean };
export type FieldState = {
  key: FieldKey; label: string; candidates: Candidate[]; hash: string;
  state: "missing" | "conflict" | "agreed" | "confirmed"; problem: string | null; confirmation: Confirmation | null;
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\b(inc|incorporated|llc|l l c|co|corp|corporation|ltd|limited|company)\b/g, "").replace(/\s+/g, " ").trim();
export const sha = (v: unknown) => createHash("sha256").update(typeof v === "string" ? v : JSON.stringify(v)).digest("hex");

const COUNTS = "no one two three four five six seven eight nine ten".split(" ");
const DATES = /\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{4}\b|\b(?:19|20)\d\d\b/g;
const DOLLARS = /\$\s?\d[\d.,]*(?:\s*(?:million|mm|m|thousand|k)\b)?/gi;
/** What a loss statement commits to. claims is null when it only gives a period or a total, and undefined when it says something this cannot read. */
function lossClaim(text: string) {
  const found = [...text.matchAll(/\b(\d+|zero|no|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:[a-z]+\s+)?(?:claims?|loss(?:es)?)\b(?!\s+(?:runs?|history))/gi)].map((m) => m[1].toLowerCase());
  const counts = new Set(found.map((w) => (w === "zero" ? 0 : COUNTS.includes(w) ? COUNTS.indexOf(w) : Number(w))));
  const rest = text.replace(DATES, " ").replace(DOLLARS, " ").replace(/\b(period|policy|covered|covers|valued|valuation|date|total|incurred|as|of|the|in|to|from|through|and)\b/gi, " ");
  return {
    claims: counts.size === 1 ? [...counts][0] : counts.size || /[a-z0-9]/i.test(rest) ? undefined : null,
    dates: [...datesIn(text), ...(text.match(/\b(?:19|20)\d\d\b/g) ?? [])],
    money: (text.match(DOLLARS) ?? []).map((x) => amountsIn(x)[0]),
  };
}
/** Two statements from one loss run agree unless their counts, dates or dollars clash. Anything unreadable goes to a person. */
function sameLosses(a: string, b: string) {
  if (norm(a) === norm(b)) return true;
  const x = lossClaim(a), y = lossClaim(b);
  if (x.claims === undefined || y.claims === undefined) return false;
  if ((x.claims === 0 || y.claims === 0) && [...x.money, ...y.money].some((m) => m > 0)) return false;
  const nested = <T>(p: T[], q: T[]) => p.every((v) => q.includes(v)) || q.every((v) => p.includes(v));
  return (x.claims === null || y.claims === null || x.claims === y.claims) && nested(x.dates, y.dates) && nested(x.money, y.money);
}

export function fileState(docs: Doc[], facts: Fact[], confirmations: Confirmation[]) {
  const docOf = new Map(docs.map((d) => [d.id, d]));
  const live = facts.filter((f) => docOf.has(f.documentId));

  const candidatesFor = (key: FieldKey): Candidate[] => {
    const found: Candidate[] = [];
    const add = (value: string, amount: number | null, fs: Fact[], summed = false) => {
      const same = found.find((c) => (amount !== null ? c.amount === amount : norm(c.value) === norm(value)));
      const c = same ?? { value, amount, factIds: [], documentIds: [], summed: false };
      if (!same) found.push(c);
      c.factIds.push(...fs.map((f) => f.id));
      c.documentIds = [...new Set([...c.documentIds, ...fs.map((f) => f.documentId)])];
      c.summed ||= summed;
    };
    if (key === "total_insured_value") {
      for (const f of live.filter((f) => f.field === "stated_total_value")) add(usd(f.amount!), f.amount, [f]);
      for (const d of docs) {
        const rows = live.filter((f) => f.field === "location_value" && f.documentId === d.id);
        if (rows.length) { const sum = rows.reduce((n, f) => n + f.amount!, 0); add(usd(sum), sum, rows, true); }
      }
    } else if (key === "loss_history") {
      // Only a loss run counts. A broker or an applicant saying "no losses" is a claim, not evidence.
      const said: Fact[][] = [];
      for (const f of live.filter((f) => f.field === "loss_history" && docOf.get(f.documentId)!.type === "loss_run")) {
        const same = said.find((g) => g.every((x) => x.documentId === f.documentId && sameLosses(x.value, f.value)));
        if (same) same.push(f); else said.push([f]);
      }
      // Show the statement that gives a count, and the fuller one if several do.
      const detail = (f: Fact) => (lossClaim(f.value).claims != null ? 1e6 : 0) + f.value.length;
      for (const g of said) add(g.reduce((a, b) => (detail(b) > detail(a) ? b : a)).value, null, g);
    } else {
      for (const f of live.filter((f) => f.field === key)) add(f.amount !== null ? usd(f.amount) : f.value, f.amount, [f]);
    }
    return found;
  };

  const fields: FieldState[] = FIELDS.map(({ key, label }) => {
    const candidates = candidatesFor(key);
    const hash = sha(candidates.map((c) => [c.value, c.amount, [...c.documentIds].sort()]));
    const confirmation = confirmations.filter((c) => c.field === key && c.candidatesHash === hash).at(-1) ?? null;
    const badLossRun = key === "loss_history" ? docs.find((d) => d.type === "loss_run" && d.unreadable) : undefined;
    // Descriptions of operations are worded differently in every document, so wording alone is not a conflict.
    const conflict = candidates.length > 1 && key !== "operations";
    const problem = badLossRun && !candidates.length
      ? `${badLossRun.name} could not be read, so losses are unknown.`
      : !candidates.length ? `${label} is missing.`
      : conflict ? `${label} differs between documents: ${candidates.map((c) => c.value).join(" and ")}.` : null;
    const state = confirmation ? "confirmed" : !candidates.length ? "missing" : conflict ? "conflict" : "agreed";
    return { key, label, candidates, hash, state, problem: confirmation ? null : problem, confirmation };
  });

  const tiv = fields.find((f) => f.key === "total_insured_value")!;
  const exposure = tiv.confirmation?.amount ?? (tiv.state === "agreed" ? tiv.candidates[0].amount : null);
  return {
    fields,
    problems: fields.flatMap((f) => (f.problem ? [f.problem] : [])),
    exposure,
    losses: live.filter((f) => f.field === "loss"),
    locations: live.filter((f) => f.field === "location_value"),
    clarifications: live.filter((f) => f.field === "clarification"),
    allConfirmed: fields.every((f) => f.state === "confirmed"),
    basisHash: sha([docs.map((d) => d.id).sort(), fields.map((f) => [f.key, f.hash, f.confirmation?.id ?? null])]),
  };
}
export type FileState = ReturnType<typeof fileState>;
