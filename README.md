# Tarnfield submission intake and underwriting triage

Two agents read a broker submission and prepare it for an underwriter. An assistant checks what they found. A person makes every decision to quote, decline or refer, and the record shows what that person saw.

**Try it:** https://tarnfield-underwriting-plum.vercel.app

No sign-in. Each visitor gets a private copy of five sample submissions. "Working as" at the top switches between an assistant, two underwriters and compliance. "Reset demo" starts a fresh copy.

Tarnfield, its brokers, its guide and every document here are invented.

## A five minute tour

1. As **Mia Chen**, open Northline (TF-1042), claim it and run the agents.
2. The application says $4,800,000. The schedule adds up to $5,400,000. Open both sources from the fact list.
3. Edit the drafted request and send it. Receive the simulated reply. The agents read only the new document.
4. Confirm the $5.4M value with a reason, confirm the fields that agree, prepare a brief for Alex and hand off.
5. As **Alex Rivera** ($5M limit), try to quote. It is blocked. Refer to Priya.
6. As **Priya Nair** ($10M limit), make your own decision.
7. As **Jordan Blake**, open Record, then "See the record as it stood" on Alex's referral.

To check that the agents are real, open values.xlsx on any file in review, choose "Change a number and run the agents again", then compare the tool calls under Agent activity.

| Sample | What it tests |
| --- | --- |
| Northline Office Supply | The application and the schedule disagree about value |
| Brightwater Cold Storage | No loss history was sent |
| Summit Machine Works | The loss run is a scan with no text. It must not read as "no losses" |
| Redhawk Novelties | The operations are outside the appetite guide |
| Maple Grove Furniture | A clean file |

## What the agents do

| | Intake agent | Triage agent |
| --- | --- | --- |
| Job | Read each document and record what it says, with the exact source | Classify the operations, apply the guide, draft the broker request, write the brief |
| Tools | `read_page`, `read_sheet`, `record_facts`, `finish_intake` | `get_file`, `classify_operations`, `evaluate_rules`, `draft_broker_request`, `submit_brief` |
| Cannot | Choose between conflicting values | Contact a broker, or record a decision |

Neither agent has a tool that sends a message or decides anything.

The model reads and writes. Code does everything that has to be exact:

- **Facts.** A fact is refused unless its words, number or date are on the page or in the cell it cites. The agent gets the reason and can try again.
- **Totals and conflicts.** Code adds up the schedule and compares the documents.
- **Rules.** The guide runs in code, in order: D01 evidence, A01 appetite, U01 authority, Q01 eligible. The agent's suggestion must match the result.
- **Dollar figures.** A brief or a drafted request is refused if it contains an amount that is not in the file.
- **Authority.** The server checks the decision maker's limit when the decision is recorded, whatever the screen shows.

Instructions inside a broker's document are treated as evidence, never as instructions.

When an agent fails, nothing it wrote is used. The assistant can retry, or enter the values from the documents and hand off without a brief. The record then says there was no suggestion.

## How it is built

```
Browser -> Next.js server actions -> workflow.ts (who may do what, and when)
                                        |-> agents.ts -> the model, through Vercel AI Gateway
                                        |-> rules.ts, evidence.ts, file-state.ts (plain code)
                                        '-> Postgres (append-only record)
```

| File | What it holds |
| --- | --- |
| `src/lib/workflow.ts` | Every state change, with its role, ownership and staleness checks |
| `src/lib/agents.ts` | Both prompts, their tools and the loop that runs them |
| `src/lib/evidence.ts` | Reads PDFs and spreadsheets, and checks facts against them |
| `src/lib/file-state.ts` | Works out missing, conflicting, agreed and confirmed fields |
| `src/lib/rules.ts` | The appetite and authority guide |
| `db/schema.sql` | Tables, and the triggers that block edits to the record |

**The record.** Documents, facts, confirmations, recommendations, messages, decisions and events can be added but not changed. Database triggers refuse updates and deletes. Each decision stores a full copy of what the person saw, with file hashes, guide version, model and prompt version. A database administrator could still remove the triggers. A production version should also copy the record to write-once storage.

**Stale screens and double clicks.** Every action carries the file's lock number. If the file has moved on, the action is refused.

**Why a small agent loop instead of a framework.** The tools are narrow, and every call has to land in the audit record. The loop is about 60 lines and can be read in one sitting.

## Which model it runs on

The live demo uses DeepSeek V4.1 Flash (`deepseek/deepseek-v4.1-flash`), and every completed agent run so far used it. The code defaults to Claude Opus 5.6, which needs paid AI Gateway credit and **has not been tested here**. Each run saves its model name and prompt version, and Agent activity shows both.

## How often it reads files correctly

`npm run measure -- 3` scores the agents on 28 invented submissions that are separate from the five demo files. They include conflicts, missing papers, a scan, loss runs for another company and an instruction hidden in an application. The right answers were written before the agents saw the files.

The first score, on 20 files, found a real fault. The agent often left out a different company name on a loss run, or a different start date in the broker's email, so the app had nothing to compare and suggested a quote. Eight more files were written before the fix, to see whether the fault was wider and whether the fix worked beyond the files that exposed it. Three of the eight are clean files that should not be flagged.

Results with DeepSeek V4.1 Flash, three reads of each file, 30 and 31 December 2026:

| Measure | First 20, before | First 20, after | New 8, before | New 8, after |
| --- | --- | --- | --- | --- |
| Files fully right on all three reads | 17 of 20 | 20 of 20 | 3 of 8 | 8 of 8 |
| Reads fully right | 54 of 60 | 60 of 60 | 12 of 24 | 24 of 24 |
| Reads wrongly shown as ready to quote, out of those that needed a question, referral or decline | 5 of 36 | 0 of 36 | 10 of 15 | 0 of 15 |

The agent is now told to record every company name and requested start it reads. Code then looks for dates, and for loss runs and applications with no company name recorded, and asks the agent to look again. It asks once, so this lowers the risk and does not remove it.

A perfect score on these files does not mean the agents are always right:

- One author wrote the files, the answers and the fix. They are shorter and tidier than real broker documents.
- Three reads of one file show consistency. They are not three separate files.
- The wording of briefs and broker messages is not scored.
- An earlier run is not counted, because its email subjects gave the agents hints.

## Run it

You need Node 24 or later, a Postgres database and a Vercel project with AI Gateway credit. Free credit covers DeepSeek but not Claude Opus, so without paid credit add `AGENT_MODEL=deepseek/deepseek-v4.1-flash` to `.env.local`.

```bash
npm install
npx vercel link
npx vercel env pull .env.local   # DATABASE_URL and a short-lived gateway token
npm run migrate
npm run dev
```

```bash
npm test                               # rules, evidence and workflow, with no network
npm run test:hosted                    # locking against your real database
npm run case -- northline              # both agents on the real model
npm run case -- northline D3=1900000   # again, after changing one cell
npm run measure -- 3                   # score 28 invented files, three reads each
```

`npm test` uses a scripted model double so it can force failures. The product never uses it.

| Setting | Default | Purpose |
| --- | --- | --- |
| `AGENT_MODEL` | `anthropic/claude-opus-5.6` | Model used by both agents. The live demo sets it to DeepSeek |
| `RUNS_PER_VISITOR` | 40 | Agent runs for each demo copy |
| `RUNS_PER_DAY` | 200 | Agent runs for the whole demo |

## What is a stand-in

| Real system | Here |
| --- | --- |
| Shared inbox | Sample files, "Add submission", and a simulated reply box. No email is sent |
| Policy system | One page per file, showing what would be written there |
| Single sign-on | The "Working as" menu. Roles and limits are still checked on the server |
| Appetite and authority guide | An invented four rule guide |

## Assumptions

**About the business**

- An underwriter's authority depends on total insured value. A real guide would also use class, location, losses and limits.
- The standard limit is $5M and the senior limit is $10M. Above $10M nobody here can quote, and escalation happens outside the tool.
- Any underwriter may decline.
- A quote decision records the intent to quote. Pricing and terms stay in the policy system.
- Asking the broker a useful question counts as the first response. A referral does not, so the broker's clock keeps running.
- Every required field needs a named person to confirm it, even when the documents agree.
- Operations the guide does not describe go to a person with a question. They are never declined for that reason.

**About the documents**

- PDFs have a text layer. There is no OCR, so a scan is reported as unreadable.
- Spreadsheets are `.xlsx`. Uploads are limited to 3.5 MB in total.
- Working hours are weekdays in US Eastern time. Public holidays are not taken into account.

## Known limits

- **Accuracy on real files is not measured.** The score above comes from invented files that are shorter and tidier than real broker documents.
- **No time saving is claimed.** The product measures time to first response and time to underwriter readiness separately, so Tarnfield can compare them with its own baseline.
- A start date written without a year, such as "May 1", is not read. Company names are compared without endings such as Inc. and LLC, so two companies that differ only in that ending look the same.
- A cited source proves the words are on the page. It does not prove the agent understood them, which is why a person confirms each field.
- `npm audit` reports issues in packages that `exceljs` depends on. Review or replace it before using real broker files.
- Demo copies are not deleted automatically. A production version needs a retention policy.
- Not built: pricing, real email, OCR, analytics and a chatbot.

## Before a pilot

1. Connect the real inbox, policy system and single sign-on.
2. Replace the guide with Tarnfield's own, reviewed by underwriting and compliance.
3. Pass the tests below.
4. Agree data handling with the model provider, including retention and region.

## How a pilot would prove the rest

Agree each pass mark with Tarnfield before looking at any result.

| Claim | Test | What it needs |
| --- | --- | --- |
| It reads real files correctly | Run about 300 past submissions. Two people label each one without seeing the agents' output. Compare the agents with those labels, and with what the assistants keyed in at the time | Past submissions, cleared for use, and two people to label them |
| It misses nothing serious | Count files shown as ready to quote that needed a question, a referral or a decline. If none of 300 such files is missed, the true rate is probably below about 1% (95% confidence) | 300 files that needed action, so more than 300 in total |
| It saves hands-on time | Assistants prepare comparable files both by hand and with the app, in alternating order. Time each one, including checking and corrections | A few assistants for a day or two |
| Brokers hear back sooner | Compare working hours to first response with a baseline measured the same way over the same weeks. Track queue time separately, since much of the three days may be waiting | A baseline from the shared inbox, then a live pilot with part of the team |
| It connects to Tarnfield's systems | Every test email arrives once with all its attachments. Every decision reaches the policy system once. Roles and limits come from single sign-on | A test mailbox, a policy system sandbox and a test sign-on |
