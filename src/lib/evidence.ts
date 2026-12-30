import ExcelJS from "exceljs";
import { extractText, getDocumentProxy } from "unpdf";

export type Parsed =
  | { kind: "text"; pages: string[] }
  | { kind: "sheet"; sheets: { name: string; rows: { cell: string; text: string; number: number | null }[][] }[] };

export async function parseDocument(kind: string, content: Buffer): Promise<Parsed> {
  if (kind === "email") return { kind: "text", pages: [content.toString("utf8")] };
  if (kind === "pdf") {
    const { text } = await extractText(await getDocumentProxy(new Uint8Array(content)), { mergePages: false });
    return { kind: "text", pages: text };
  }
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(content as unknown as ArrayBuffer);
  return {
    kind: "sheet",
    sheets: book.worksheets.map((ws) => {
      const rows: { cell: string; text: string; number: number | null }[][] = [];
      ws.eachRow((row) => {
        const cells: (typeof rows)[number] = [];
        row.eachCell((c) => {
          const v = c.value && typeof c.value === "object" && "result" in c.value ? c.value.result : c.value;
          const text = v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === "object" && v !== null ? c.text : String(v ?? "");
          cells.push({ cell: c.address, text, number: typeof v === "number" ? v : null });
        });
        rows.push(cells);
      });
      return { name: ws.name, rows };
    }),
  };
}

export const squash = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();

export function amountsIn(text: string) {
  return [...text.matchAll(/(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(million|mm|m|thousand|k)?(?![a-z0-9])/gi)].map((m) => {
    const unit = m[2]?.toLowerCase();
    return Math.round(+m[1].replace(/,/g, "") * (!unit ? 1 : unit.startsWith("m") ? 1e6 : 1e3) * 100) / 100;
  });
}

/** US order, so 4/1/27 is April 1. shortcut: a date with no year is not read, add the submission year when real emails need it. */
export function datesIn(text: string) {
  const out = [...text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)].map((m) => m[0]);
  for (const m of text.matchAll(/\b(\d{1,2})([/-])(\d{1,2})\2(\d{4}|\d{2})\b/g)) out.push(`${m[4].padStart(4, "20")}-${m[1].padStart(2, "0")}-${m[3].padStart(2, "0")}`);
  const months = "january february march april may june july august september october november december".split(" ");
  const add = (month: string, day: string, year: string) => {
    const i = months.findIndex((x) => x.startsWith(month.toLowerCase()));
    if (i >= 0) out.push(`${year}-${String(i + 1).padStart(2, "0")}-${day.padStart(2, "0")}`);
  };
  for (const m of text.matchAll(/\b([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})\b/gi)) add(m[1], m[2], m[3]);
  for (const m of text.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)? (?:of )?([a-z]{3,9})\.?,? (\d{4})\b/gi)) add(m[2], m[1], m[3]);
  return out;
}

export const FACT_FIELDS = [
  "insured_name", "effective_date", "operations", "stated_total_value", "location_value",
  "liability_limit", "loss_history", "loss", "clarification",
] as const;
const AMOUNT_FIELDS = new Set(["stated_total_value", "location_value", "liability_limit", "loss"]);
export type FactInput = {
  field: (typeof FACT_FIELDS)[number]; value: string; amount: number | null; label: string | null;
  page: number | null; sheet: string | null; cell: string | null; excerpt: string;
};

/** Returns null when the source really says this, otherwise the reason it was refused. */
export function checkFact(f: FactInput, doc: Parsed): string | null {
  const needsAmount = AMOUNT_FIELDS.has(f.field);
  if (needsAmount && f.amount === null) return `${f.field} needs an amount.`;
  if (doc.kind === "sheet") {
    const cell = doc.sheets.find((s) => s.name === f.sheet)?.rows.flat().find((c) => c.cell === f.cell);
    if (!cell) return `Cell ${f.sheet ?? "?"}!${f.cell ?? "?"} is empty or does not exist.`;
    if (needsAmount) {
      const actual = cell.number ?? amountsIn(cell.text)[0];
      if (actual !== f.amount) return `Cell ${f.cell} holds ${cell.text}, not ${f.amount}.`;
      return null;
    }
    if (f.field === "effective_date") return datesIn(cell.text).includes(f.value) ? null : `Cell ${f.cell} does not hold the date ${f.value}.`;
    return squash(cell.text).includes(squash(f.value)) ? null : `Cell ${f.cell} holds "${cell.text}", not "${f.value}".`;
  }
  const page = f.page ? doc.pages[f.page - 1] : undefined;
  if (page === undefined) return `Page ${f.page ?? "?"} does not exist.`;
  if (squash(f.excerpt).length < 4) return "The excerpt is too short to check.";
  if (!squash(page).includes(squash(f.excerpt))) return `Page ${f.page} does not contain that excerpt word for word.`;
  if (needsAmount && !amountsIn(f.excerpt).includes(f.amount!)) return `The excerpt does not contain the amount ${f.amount}.`;
  if (f.field === "effective_date" && !datesIn(squash(f.excerpt)).includes(f.value)) return `The excerpt does not contain the date ${f.value} (use YYYY-MM-DD).`;
  if (f.field === "insured_name" && !squash(f.excerpt).includes(squash(f.value))) return "The excerpt does not contain that name.";
  return null;
}

/** Value cells sitting in the same column as a recorded location that nobody recorded. A row equal to the sum is a total. */
export function unreadRows(doc: Parsed, recorded: { sheet: string | null; cell: string | null; amount: number | null }[]) {
  if (doc.kind !== "sheet") return [];
  const sum = recorded.reduce((n, r) => n + (r.amount ?? 0), 0);
  return doc.sheets.flatMap((s) => {
    const mine = recorded.filter((r) => r.sheet === s.name);
    const columns = new Set(mine.map((r) => r.cell!.replace(/\d+/, "")));
    return s.rows.flat()
      .filter((c) => c.number !== null && columns.has(c.cell.replace(/\d+/, "")) && c.number !== sum && !mine.some((r) => r.cell === c.cell))
      .map((c) => `${s.name}!${c.cell} = ${c.text}`);
  });
}

/** What a document says about names and dates that nobody recorded. A missed one would hide a conflict, so the agent is asked again. */
export function unrecorded(doc: Parsed, type: string, recorded: { field: string; value: string }[]) {
  if (doc.kind !== "text") return [];
  const has = (field: string, value?: string) => recorded.some((r) => r.field === field && (value === undefined || r.value === value));
  // Loss runs are full of claim and policy dates. None of them is a requested start.
  const dates = type === "loss_run" ? [] : [...new Set(datesIn(squash(doc.pages.join(" "))))].filter((d) => !has("effective_date", d));
  return [
    ...((type === "loss_run" || type === "application") && !has("insured_name") ? ["has no insured_name recorded. Record the company it names, even if that is not the applicant."] : []),
    ...dates.map((d) => `mentions ${d}, which is not recorded. If it is a requested start, record it as effective_date. If it is any other date, leave it out.`),
  ];
}

/** Dollar figures in agent prose that do not come from the file. */
export function unsupportedAmounts(text: string, known: number[]) {
  const ok = new Set(known);
  for (const a of known) for (const b of known) ok.add(Math.abs(a - b));
  return [...text.matchAll(/\$\s?[\d.,]+\s*(?:million|mm|m|thousand|k)?(?![a-z0-9])/gi)]
    .map((m) => m[0].replace(/[.,\s]+$/, ""))
    .filter((s) => !ok.has(amountsIn(s)[0]));
}
