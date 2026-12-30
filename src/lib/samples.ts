// Five invented submissions. `hours` is how many working hours ago each one arrived.
export type Sample = {
  key: string; ref: string; hours: number; subject: string; broker: string; firm: string; files: string[];
  reply?: string; purpose: string;
};
export const SAMPLES: Sample[] = [
  { key: "northline", ref: "TF-1042", hours: 20, subject: "Northline Office Supply, property and GL, 3/1 start", broker: "Tom Becker", firm: "Becker & Lane Insurance Brokers",
    files: ["broker-email.txt", "application.pdf", "values.xlsx", "loss-run.pdf"], purpose: "Values disagree",
    reply: "Hi Mia,\n\nThe $5.4M schedule is current. The application predates our Dayton expansion.\n\nThanks,\nTom" },
  { key: "brightwater", ref: "TF-1043", hours: 13, subject: "New submission: Brightwater Cold Storage", broker: "Elena Marsh", firm: "Harbor Point Risk Partners",
    files: ["broker-email.txt", "application.pdf", "values.xlsx"], purpose: "Loss history missing" },
  { key: "summit", ref: "TF-1044", hours: 9, subject: "Summit Machine Works renewal, please quote", broker: "Tom Becker", firm: "Becker & Lane Insurance Brokers",
    files: ["broker-email.txt", "application.pdf", "values.xlsx", "loss-run-scan.pdf"], purpose: "Loss run is a scan with no text" },
  { key: "redhawk", ref: "TF-1045", hours: 6, subject: "Redhawk Novelties, quick turnaround please", broker: "Sam Ortega", firm: "Ortega Commercial Lines",
    files: ["broker-email.txt", "application.pdf", "values.xlsx", "loss-run.pdf"], purpose: "Outside appetite" },
  { key: "maple", ref: "TF-1046", hours: 2, subject: "Maple Grove Furniture, 2 showrooms", broker: "Elena Marsh", firm: "Harbor Point Risk Partners",
    files: ["broker-email.txt", "application.pdf", "values.xlsx", "loss-run.pdf"], purpose: "Clean file" },
];
