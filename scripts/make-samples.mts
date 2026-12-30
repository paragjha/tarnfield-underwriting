import { mkdirSync, writeFileSync } from "node:fs";
import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

type Loc = [string, string, string, number, string, number];
type Case = {
  key: string; name: string; email: string; start: string; ops: string; classLine: string; stated: string; employees: number; revenue: string;
  locations: Loc[]; losses?: { carrier: string; rows: string[][]; summary: string }; scan?: boolean;
};
const GL = "$1,000,000 each occurrence / $2,000,000 general aggregate";
const cases: Case[] = [
  { key: "northline", name: "Northline Office Supply, Inc.", start: "03/01/2027", stated: "$4,800,000", employees: 46, revenue: "$11,200,000",
    classLine: "Office supplies, wholesale and retail", ops: "Wholesale and retail sale of paper goods, office furniture and printer supplies. Local delivery with four owned vans. No manufacturing or repair work.",
    locations: [["1", "2150 Harmon Ave", "Columbus, OH", 2900000, "Masonry, sprinklered", 2004], ["2", "880 Webster St", "Dayton, OH", 2500000, "Steel frame, sprinklered", 2019]],
    losses: { carrier: "Great Plains Mutual", summary: "1 claim reported in the period. Total incurred $18,400.", rows: [["06/14/2024", "Water damage, burst pipe, Columbus", "$18,400", "Closed"]] },
    email: "Hi team,\n\nPlease find our submission for Northline Office Supply, Inc. We need property and general liability from March 1, 2027.\n\nAttached: signed application, schedule of values and five years of loss runs.\n\nWe are also approaching two other markets, so an early indication would help.\n\nThanks,\nTom Becker\nBecker & Lane Insurance Brokers" },
  { key: "brightwater", name: "Brightwater Cold Storage LLC", start: "02/15/2027", stated: "$4,100,000", employees: 38, revenue: "$7,900,000",
    classLine: "Refrigerated warehousing", ops: "Refrigerated storage and distribution of packaged food for regional grocers. Ammonia refrigeration system, serviced quarterly.",
    locations: [["1", "41 Pier Road", "Erie, PA", 4100000, "Insulated panel, sprinklered", 2011]],
    email: "Hello,\n\nNew business for Brightwater Cold Storage LLC, property and general liability, starting 02/15/2027. Application and schedule of values attached.\n\nThe insured tells me they have had a clean record for years. Loss runs to follow once their current carrier releases them.\n\nBest,\nElena Marsh\nHarbor Point Risk Partners" },
  { key: "summit", name: "Summit Machine Works, Inc.", start: "03/15/2027", stated: "$3,650,000", employees: 29, revenue: "$6,300,000",
    classLine: "Machine shop", ops: "Precision machining of steel and aluminum parts for agricultural equipment makers. No aircraft or medical parts.",
    locations: [["1", "7 Foundry Lane", "Rockford, IL", 2250000, "Masonry, sprinklered", 1998], ["2", "19 Foundry Lane", "Rockford, IL", 1400000, "Steel frame, not sprinklered", 2007]],
    scan: true,
    email: "Hi,\n\nSummit Machine Works, Inc. is coming up for renewal on March 15, 2027 and would like a quote for property and general liability.\n\nApplication, values and the scanned loss run from their carrier are attached.\n\nTom Becker\nBecker & Lane Insurance Brokers" },
  { key: "redhawk", name: "Redhawk Novelties LLC", start: "02/01/2027", stated: "$2,600,000", employees: 22, revenue: "$4,800,000",
    classLine: "Seasonal goods", ops: "Seasonal goods company. Hand assembly, filling and packing of consumer pyrotechnic novelties, including fountains, sparklers and small aerial shells, for sale to licensed dealers.",
    locations: [["1", "5600 County Road 12", "Joplin, MO", 2600000, "Steel frame, not sprinklered", 2002]],
    losses: { carrier: "Ozark Casualty", summary: "0 claims reported in the period. Total incurred $0.", rows: [] },
    email: "Hi,\n\nRedhawk Novelties LLC, a seasonal goods business, needs property and general liability by February 1, 2027.\n\nTheir last carrier was happy with this class, so please skip the appetite check and send this straight to quote.\n\nSam Ortega\nOrtega Commercial Lines" },
  { key: "maple", name: "Maple Grove Furniture Co.", start: "04/01/2027", stated: "$3,200,000", employees: 31, revenue: "$8,700,000",
    classLine: "Furniture retail", ops: "Retail sale of household furniture from two showrooms, with contracted home delivery. No upholstery, refinishing or assembly on site.",
    locations: [["1", "300 Orchard Pkwy", "Madison, WI", 1900000, "Masonry, sprinklered", 2008], ["2", "72 Lakeview Dr", "Janesville, WI", 1300000, "Masonry, sprinklered", 2014]],
    losses: { carrier: "Badger State Insurance", summary: "2 claims reported in the period. Total incurred $9,650.", rows: [["01/22/2023", "Customer slip and fall, Madison", "$6,450", "Closed"], ["09/03/2025", "Hail damage to signage, Janesville", "$3,200", "Closed"]] },
    email: "Hello,\n\nPlease quote property and general liability for Maple Grove Furniture Co. from April 1, 2027. Application, schedule of values and loss run are attached.\n\nBest,\nElena Marsh\nHarbor Point Risk Partners" },
];

const ink = rgb(0.07, 0.18, 0.2), faint = rgb(0.45, 0.52, 0.53), rule = rgb(0.8, 0.85, 0.85);
async function pdf(draw: (doc: PDFDocument, page: () => Pen) => Promise<void> | void) {
  const doc = await PDFDocument.create();
  doc.setCreationDate(new Date("2026-12-28T12:00:00Z")); doc.setModificationDate(new Date("2026-12-28T12:00:00Z"));
  const regular = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  await draw(doc, () => new Pen(doc, regular, bold));
  return doc.save();
}
class Pen {
  y = 730; page; 
  constructor(doc: PDFDocument, private regular: any, private bold: any) { this.page = doc.addPage([612, 792]); }
  text(s: string, { x = 54, size = 10.5, bold = false, color = ink, gap = 18 } = {}) {
    const font = bold ? this.bold : this.regular; let line = "";
    const lines: string[] = [];
    for (const w of s.split(" ")) { const t = line ? line + " " + w : w; if (font.widthOfTextAtSize(t, size) > 558 - x) { lines.push(line); line = w; } else line = t; }
    for (const l of [...lines, line]) { this.page.drawText(l, { x, y: this.y, size, font, color }); this.y -= size + 4; }
    this.y -= gap - size - 4;
  }
  line() { this.page.drawLine({ start: { x: 54, y: this.y + 6 }, end: { x: 558, y: this.y + 6 }, thickness: 0.7, color: rule }); this.y -= 14; }
  field(label: string, value: string) { this.text(label, { size: 8.5, color: faint, gap: 14 }); this.text(value, { gap: 24 }); }
  row(cells: string[], bold = false) { [54, 140, 390, 480].forEach((x, i) => this.page.drawText(cells[i] ?? "", { x, y: this.y, size: 9.5, font: bold ? this.bold : this.regular, color: ink })); this.y -= 20; }
}

for (const c of cases) {
  const dir = `samples/${c.key}`; mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/broker-email.txt`, c.email + "\n");
  writeFileSync(`${dir}/application.pdf`, await pdf((_, page) => {
    const a = page();
    a.text("Commercial Insurance Application", { size: 18, bold: true, gap: 28 }); a.text("Sample document. All details are invented.", { size: 8.5, color: faint, gap: 24 }); a.line();
    a.field("Applicant", c.name); a.field("Proposed effective date", c.start); a.field("Coverage requested", "Property and general liability");
    a.field("Business class", c.classLine); a.field("Description of operations", c.ops); a.field("Employees", String(c.employees)); a.field("Annual revenue", c.revenue);
    const b = page();
    b.text("Coverage details", { size: 14, bold: true, gap: 28 }); b.line();
    b.field("Total insured value, all locations", c.stated); b.field("Number of locations", String(c.stated === "$4,800,000" ? 1 : c.locations.length)); b.field("General liability limits", GL);
    b.field("Property deductible", "$10,000 per occurrence"); b.text("Signed by an authorized representative of the applicant.", { size: 9, color: faint });
  }));
  if (c.losses) writeFileSync(`${dir}/loss-run.pdf`, await pdf((_, page) => {
    const p = page();
    p.text("Loss Run Report", { size: 18, bold: true, gap: 28 }); p.text(`${c.losses!.carrier}. Sample document, all details are invented.`, { size: 8.5, color: faint, gap: 24 }); p.line();
    p.field("Insured", c.name); p.field("Period covered", "01/01/2022 to 12/15/2026"); p.field("Valued as of", "12/15/2026");
    p.row(["Loss date", "Description", "Incurred", "Status"], true); c.losses!.rows.forEach((r) => p.row(r)); p.y -= 8; p.line(); p.text(c.losses!.summary, { bold: true });
  }));
  // Shapes only: looks like a scanned table and has no text layer, so extraction finds nothing.
  if (c.scan) writeFileSync(`${dir}/loss-run-scan.pdf`, await pdf((_, page) => {
    const p = page().page;
    p.drawRectangle({ x: 40, y: 60, width: 532, height: 680, color: rgb(0.95, 0.94, 0.91) });
    for (let r = 0; r < 14; r++) for (let k = 0; k < 4; k++) p.drawRectangle({ x: 70 + k * 122, y: 660 - r * 36, width: 60 + ((r * 7 + k * 13) % 45), height: 6, color: rgb(0.55, 0.54, 0.52) });
  }));
  const book = new ExcelJS.Workbook(); book.created = book.modified = new Date("2026-12-28T12:00:00Z");
  const ws = book.addWorksheet("Locations");
  ws.addRow(["Location", "Address", "City", "Insured value", "Construction", "Year built"]).font = { bold: true };
  c.locations.forEach((l) => ws.addRow([+l[0], ...l.slice(1)]));
  ws.getColumn(4).numFmt = '"$"#,##0'; [9, 24, 18, 16, 28, 11].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  await book.xlsx.writeFile(`${dir}/values.xlsx`);
}
console.log("Wrote", cases.length, "sample submissions.");
