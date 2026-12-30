export const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

const ET = "America/New_York";
export const when = (d: Date | string) =>
  new Date(d).toLocaleString("en-US", { timeZone: ET, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET";
export const day = (iso: string) =>
  new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

const STEP = 15 * 60_000;
const clock = new Intl.DateTimeFormat("en-US", { timeZone: ET, weekday: "short", hour: "numeric", hourCycle: "h23" });
function isWorking(ms: number) {
  const p = Object.fromEntries(clock.formatToParts(ms).map((x) => [x.type, x.value]));
  return p.weekday !== "Sat" && p.weekday !== "Sun" && +p.hour >= 9 && +p.hour < 17;
}

// shortcut: Mon to Fri, 9 to 5 Eastern, in 15 minute steps with no holidays. Use a business calendar in a pilot.
export function workingHours(from: Date | string, to: Date | string = new Date()) {
  const end = +new Date(to);
  let steps = 0;
  for (let t = +new Date(from); t + STEP <= end; t += STEP) if (isWorking(t)) steps++;
  return steps / 4;
}
export function workingHoursAgo(hours: number, now = Date.now()) {
  let t = now;
  for (let left = hours * 4; left > 0; ) if (isWorking((t -= STEP))) left--;
  return new Date(t);
}
export const age = (h: number) => (h < 1 ? "Under 1 working hour" : h < 16 ? `${Math.floor(h)} working hours` : `${Math.floor(h / 8)} working days`);

/** "Underwriter, $5M limit" mid-sentence, without touching the amount. */
export const lower = (s: string) => s[0].toLowerCase() + s.slice(1);
