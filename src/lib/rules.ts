import { usd } from "./format";

export type Action = "needs_info" | "quote" | "decline" | "refer";
export const ACTION_LABEL: Record<Action, string> = {
  needs_info: "Ask the broker",
  quote: "Quote",
  decline: "Decline",
  refer: "Refer",
};

export const OPERATIONS = {
  wholesale_retail: "Wholesale, retail and office goods",
  warehousing: "Warehousing, storage and distribution",
  light_manufacturing: "Light manufacturing and machining",
  professional_services: "Offices and professional services",
  fireworks_manufacturing: "Making, assembling or packing fireworks or pyrotechnics",
  not_in_guide: "Not described in the guide",
} as const;
export type OperationsClass = keyof typeof OPERATIONS;

export const RULESET = {
  version: "1.0",
  note: "Fictional guide, applied in this order. The first rule that applies sets the suggestion.",
  rules: [
    { id: "D01", name: "Evidence", text: "A missing required item, an unreadable loss run or conflicting values keep the file in review. An unreadable attachment never means zero losses." },
    { id: "A01", name: "Appetite", text: "Fireworks manufacturing is outside the guide. Suggest decline and cite the operations description. Operations the guide does not describe go to a person with a question, never to a decline." },
    { id: "U01", name: "Authority", text: "Total insured value above the reviewer's limit means refer. Standard limit $5M, senior limit $10M." },
    { id: "Q01", name: "Eligible", text: "If every check passes, suggest a quote review. The agents never set a price, bind cover or contact a broker." },
  ],
};

export type RuleResult = { id: string; outcome: "applies" | "clear" | "not_reached"; detail: string };

export function evaluateRules(input: { problems: string[]; operations: OperationsClass | null; exposure: number | null; limit: number }) {
  const { operations, exposure, limit } = input;
  const problems = [...input.problems];
  if (!problems.length && exposure === null) problems.push("Total insured value is missing.");
  if (!operations) problems.push("Operations have not been classified.");
  if (operations === "not_in_guide") problems.push("The guide does not describe these operations.");

  const checks: [string, boolean, string, Action][] = [
    ["D01", problems.length > 0, problems.length ? problems.join(" ") : "Required evidence is present and agrees.", "needs_info"],
    ["A01", operations === "fireworks_manufacturing", operations ? `Operations read as: ${OPERATIONS[operations]}.` : "", "decline"],
    ["U01", exposure !== null && exposure > limit, exposure === null ? "" : `${usd(exposure)} insured value against a ${usd(limit)} limit.`, "refer"],
    ["Q01", true, "Every check passed.", "quote"],
  ];
  let action: Action | null = null;
  const results: RuleResult[] = checks.map(([id, hit, detail, then]) => {
    if (action) return { id, outcome: "not_reached", detail: "An earlier rule already applies." };
    if (hit) action = then;
    return { id, outcome: hit ? "applies" : "clear", detail };
  });
  return { action: action!, results };
}
