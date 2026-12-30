import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { amountsIn, checkFact, datesIn, parseDocument, unreadRows, unrecorded, unsupportedAmounts, type FactInput } from "../src/lib/evidence";
import { fileState, type Confirmation, type Doc, type Fact } from "../src/lib/file-state";
import { workingHours, workingHoursAgo } from "../src/lib/format";
import { evaluateRules } from "../src/lib/rules";

const fact = (f: Partial<FactInput>): FactInput => ({ field: "stated_total_value", value: "", amount: null, label: null, page: null, sheet: null, cell: null, excerpt: "", ...f });
const load = (p: string, kind: string) => parseDocument(kind, readFileSync(`samples/${p}`));

test("reads amounts and dates in the forms brokers use", () => {
  assert.deepEqual(amountsIn("The $5.4M schedule, $1,000,000 and 250k"), [5_400_000, 1_000_000, 250_000]);
  assert.deepEqual(datesIn("03/01/2027, March 1, 2027 and 2027-03-01"), ["2027-03-01", "2027-03-01", "2027-03-01"]);
  for (const s of ["eff. 3/1/27", "March 1st, 2027", "3-1-2027", "1 March 2027", "the 1st of March, 2027", "2027-03-01"]) {
    assert.deepEqual(datesIn(s), ["2027-03-01"], s);
    const email = { kind: "text" as const, pages: [`Cover from ${s} please`] };
    assert.equal(checkFact(fact({ field: "effective_date", value: "2027-03-01", page: 1, excerpt: `Cover from ${s}` }), email), null, s);
    assert.equal(unrecorded(email, "cover_note", []).length, 1, s);
  }
  assert.deepEqual(datesIn("Unit 12-5-B, phone 555-12-5000, 2 may apply"), []);
});

test("a name or start date nobody recorded is pointed out", () => {
  const page = (text: string) => ({ kind: "text" as const, pages: [text] });
  const email = page("Cover must start on 02/15/2027.");
  assert.match(unrecorded(email, "cover_note", [{ field: "clarification", value: "Cover must start on 02/15/2027." }])[0], /2027-02-15/);
  assert.deepEqual(unrecorded(email, "cover_note", [{ field: "effective_date", value: "2027-02-15" }]), []);
  assert.match(unrecorded(page("Cover from March\n1, 2027"), "application", [{ field: "insured_name", value: "A" }])[0], /2027-03-01/, "a date can wrap onto the next line");
  const losses = page("Insured: Oakridge Property Holdings LLC\nPeriod 01/01/2022 to 12/01/2026");
  assert.match(unrecorded(losses, "loss_run", [{ field: "loss_history", value: "No claims" }]).join(), /^has no insured_name recorded/);
  assert.deepEqual(unrecorded(losses, "loss_run", [{ field: "insured_name", value: "Oakridge Property Holdings LLC" }]), []);
});

test("a loss run for another company is a conflict, but another spelling of the same one is not", () => {
  const named = (value: string) => get(fileState(docs, [...facts, f("n", "loss", "insured_name", value)], []), "insured_name").state;
  assert.equal(named("Oakridge Property Holdings LLC"), "conflict");
  for (const same of ["NORTHLINE OFFICE SUPPLY INCORPORATED", "Northline Office Supply, L.L.C."]) assert.equal(named(same), "agreed", same);
});

test("a fact is refused unless its source really says it", async () => {
  const app = await load("northline/application.pdf", "pdf"), xls = await load("northline/values.xlsx", "xlsx");
  const ok = { amount: 4_800_000, value: "$4,800,000", page: 2, excerpt: "$4,800,000" };
  assert.equal(checkFact(fact(ok), app), null);
  assert.match(checkFact(fact({ ...ok, page: 1 }), app)!, /does not contain that excerpt/);
  assert.match(checkFact(fact({ ...ok, amount: 5_000_000 }), app)!, /does not contain the amount/);
  assert.equal(checkFact(fact({ field: "location_value", sheet: "Locations", cell: "D2", amount: 2_900_000 }), xls), null);
  assert.match(checkFact(fact({ field: "location_value", sheet: "Locations", cell: "D2", amount: 2_500_000 }), xls)!, /holds 2900000/);
  assert.match(checkFact(fact({ field: "location_value", sheet: "Locations", cell: "D9", amount: 1 }), xls)!, /does not exist/);
  assert.deepEqual(unreadRows(xls, [{ sheet: "Locations", cell: "D2", amount: 2_900_000 }]), ["Locations!D3 = 2500000"]);
});

test("a scanned loss run has no text to read", async () => {
  const scan = await load("summit/loss-run-scan.pdf", "pdf");
  assert.ok(scan.kind === "text" && scan.pages.every((p) => !p.trim()));
});

test("dollar figures in agent prose must come from the file", () => {
  assert.deepEqual(unsupportedAmounts("Totals of $4.8M and $5.4M differ by $600,000.", [4_800_000, 5_400_000]), []);
  assert.deepEqual(unsupportedAmounts("Losses were $75,000.", [18_400]), ["$75,000"]);
});

const doc = (id: string, type: Doc["type"], extra: Partial<Doc> = {}): Doc => ({ id, name: id, kind: "pdf", sha256: id, type, unreadable: null, replaces: null, addedIn: 1, ...extra });
const f = (id: string, documentId: string, field: string, value: string, amount: number | null = null): Fact => ({ id, documentId, field, value, amount, label: null, page: 1, sheet: null, cell: null, excerpt: value });
const docs = [doc("app", "application"), doc("xls", "schedule"), doc("loss", "loss_run"), doc("mail", "cover_note")];
const facts = [
  f("1", "app", "insured_name", "Northline Office Supply, Inc."), f("2", "mail", "insured_name", "Northline Office Supply"),
  f("3", "app", "effective_date", "2027-03-01"), f("4", "app", "operations", "Sells paper"), f("5", "app", "liability_limit", "$1,000,000", 1_000_000),
  f("6", "app", "stated_total_value", "$4,800,000", 4_800_000), f("7", "xls", "location_value", "", 2_900_000), f("8", "xls", "location_value", "", 2_500_000),
  f("9", "loss", "loss_history", "1 claim"),
];
const get = (s: ReturnType<typeof fileState>, k: string) => s.fields.find((x) => x.key === k)!;

test("code finds the $600,000 conflict and a confirmation settles it", () => {
  const s = fileState(docs, facts, []);
  assert.equal(get(s, "insured_name").state, "agreed");
  assert.deepEqual(get(s, "total_insured_value").candidates.map((c) => c.amount), [4_800_000, 5_400_000]);
  assert.equal(s.problems.length, 1);
  assert.equal(s.exposure, null);
  const c: Confirmation = { id: "c", field: "total_insured_value", value: "$5,400,000", amount: 5_400_000, reason: "Broker reply", actorId: "mia", sourceDocumentId: "xls", candidatesHash: get(s, "total_insured_value").hash, createdAt: "" };
  const after = fileState(docs, facts, [c]);
  assert.equal(after.exposure, 5_400_000);
  assert.notEqual(after.basisHash, s.basisHash);
  // New evidence from a new document reopens the field.
  const reopened = fileState([...docs, doc("reply", "broker_reply")], [...facts, f("10", "reply", "stated_total_value", "$6,000,000", 6_000_000)], [c]);
  assert.equal(get(reopened, "total_insured_value").state, "conflict");
});

test("one loss run worded two ways is not a conflict, but different claims are", () => {
  const losses = (...values: string[]) => get(fileState([...docs, doc("loss2", "loss_run")], [...facts.filter((x) => x.id !== "9"),
    ...values.map((v, i) => f(`h${i}`, v.startsWith("@") ? "loss2" : "loss", "loss_history", v.replace("@", "")))], []), "loss_history");
  // The exact pair a hosted run recorded.
  const pair = losses("1 claim reported, period covered 01/01/2022 to 12/15/2026", "Period covered 01/01/2022 to 12/15/2026, valued as of 12/15/2026, 1 claim");
  assert.equal(pair.state, "agreed");
  assert.deepEqual(pair.candidates[0].factIds, ["h0", "h1"], "both sources stay visible");
  const split = losses("Period covered 01/01/2022 to 12/15/2026", "One claim reported in the period. Total incurred $18,400.");
  assert.equal(split.state, "agreed");
  assert.match(split.candidates[0].value, /^One claim/, "the count is what a person confirms");
  assert.equal(losses("1 claim reported", "Total incurred $18,400").state, "agreed");
  for (const differ of [
    ["1 claim reported", "2 claims reported"], ["1 claim", "12 claims, 01/01/2022"], ["No claims in 2023", "1 claim in 2023"],
    ["1 claim in 2022", "1 claim in 2023"], ["1 claim", "1 claim in 2022", "1 claim in 2023"], ["1 claim, $18,400", "1 claim, $20,000"],
    ["1 claim", "Claims: 2"], ["1 claim", "@One claim"], ["0 claims reported", "Total incurred $18,400"],
    ["1 claim", "Three incidents reported"], ["1 claim", "Clean record"],
    ["0 claims reported in the period, total incurred $0", "No claims in 2023, 1 claim in 2024"],
  ]) assert.equal(losses(...differ).state, "conflict", differ.join(" / "));
});

test("missing or unreadable losses never read as zero", () => {
  const claimOnly = [...facts.filter((x) => x.id !== "9"), f("9", "mail", "loss_history", "Clean record for years")];
  assert.equal(get(fileState(docs, claimOnly, []), "loss_history").state, "missing");
  const unreadable = docs.map((d) => (d.id === "loss" ? { ...d, unreadable: "No text layer" } : d));
  assert.match(get(fileState(unreadable, claimOnly, []), "loss_history").problem!, /could not be read, so losses are unknown/);
});

test("rules apply in order: evidence, appetite, authority, eligible", () => {
  const base = { problems: [] as string[], operations: "wholesale_retail" as const, exposure: 5_400_000, limit: 5_000_000 };
  assert.equal(evaluateRules(base).action, "refer");
  assert.equal(evaluateRules({ ...base, limit: 10_000_000 }).action, "quote");
  assert.equal(evaluateRules({ ...base, exposure: 5_000_000 }).action, "quote");
  assert.equal(evaluateRules({ ...base, operations: "fireworks_manufacturing" }).action, "decline");
  assert.equal(evaluateRules({ ...base, operations: "fireworks_manufacturing", problems: ["Loss history is missing."] }).action, "needs_info");
  assert.equal(evaluateRules({ ...base, operations: "not_in_guide" }).action, "needs_info");
  assert.equal(evaluateRules({ ...base, exposure: null }).action, "needs_info");
  assert.deepEqual(evaluateRules(base).results.map((r) => r.outcome), ["clear", "clear", "applies", "not_reached"]);
});

test("working hours skip nights and weekends", () => {
  assert.equal(workingHours("2026-12-18T21:00:00Z", "2026-12-21T15:00:00Z"), 2); // Fri 4pm to Mon 10am ET
  const now = +new Date("2026-12-22T18:00:00Z");
  assert.equal(workingHours(workingHoursAgo(20, now), new Date(now)), 20);
});
