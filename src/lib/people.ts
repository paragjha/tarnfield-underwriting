// Stand-in for single sign-on. The browser only ever sends an id; role and limit are read from here.
export type Role = "assistant" | "underwriter" | "compliance";
export type Person = { id: string; name: string; role: Role; title: string; limit: number };

export const PEOPLE: Person[] = [
  { id: "mia", name: "Mia Chen", role: "assistant", title: "Underwriting assistant", limit: 0 },
  { id: "ben", name: "Ben Ortiz", role: "assistant", title: "Underwriting assistant", limit: 0 },
  { id: "alex", name: "Alex Rivera", role: "underwriter", title: "Underwriter, $5M limit", limit: 5_000_000 },
  { id: "priya", name: "Priya Nair", role: "underwriter", title: "Senior underwriter, $10M limit", limit: 10_000_000 },
  { id: "jordan", name: "Jordan Blake", role: "compliance", title: "Compliance, read only", limit: 0 },
];

export const person = (id: string | null | undefined) => PEOPLE.find((p) => p.id === id);
export const nameOf = (id: string | null | undefined) =>
  id === "agents" ? "Agents" : id === "broker" ? "Broker" : (person(id)?.name ?? "Nobody yet");
export const higherAuthority = (limit: number) => PEOPLE.filter((p) => p.role === "underwriter" && p.limit > limit);
