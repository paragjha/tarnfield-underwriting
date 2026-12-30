import { createHash } from "node:crypto";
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

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\b(inc|llc|co|corp|ltd|company)\b/g, "").replace(/\s+/g, " ").trim();
export const sha = (v: unknown) => createHash("sha256").update(typeof v === "string" ? v : JSON.stringify(v)).digest("hex");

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
      for (const f of live.filter((f) => f.field === "loss_history" && docOf.get(f.documentId)!.type === "loss_run")) add(f.value, null, [f]);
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
