-- Every row belongs to a visitor workspace, so panelists never see or reset each other's data.
create table if not exists workspaces (
  id uuid primary key,
  created_at timestamptz not null default now()
);

create table if not exists submissions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id),
  ref text not null,
  subject text not null,
  broker_name text not null,
  broker_firm text not null,
  sample_key text,
  received_at timestamptz not null,
  first_response_at timestamptz,
  ready_at timestamptz,
  status text not null default 'received' check (status in ('received','in_review','waiting_broker','with_underwriter','quote_intent','declined')),
  assistant_id text,
  underwriter_id text,
  version int not null default 1,
  return_question text,
  lock int not null default 0,
  unique (workspace_id, ref)
);

-- A document is never edited. A changed file is a new row that names the one it replaces.
create table if not exists documents (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references submissions(id),
  name text not null,
  kind text not null check (kind in ('email','pdf','xlsx')),
  content bytea not null,
  sha256 text not null,
  added_in int not null,
  replaces uuid references documents(id),
  created_at timestamptz not null default now()
);

create table if not exists versions (
  submission_id uuid not null references submissions(id),
  n int not null,
  document_ids uuid[] not null,
  reason text not null,
  actor_id text not null,
  created_at timestamptz not null default now(),
  primary key (submission_id, n)
);

create table if not exists agent_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id),
  submission_id uuid not null references submissions(id),
  version int not null,
  agent text not null check (agent in ('intake','triage')),
  status text not null default 'running' check (status in ('running','completed','failed')),
  model text not null,
  prompt_version text not null,
  started_by text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  error text,
  usage jsonb,
  recorded boolean not null default false
);
create unique index if not exists one_live_run on agent_runs (submission_id) where status = 'running';

create table if not exists run_steps (
  run_id uuid not null references agent_runs(id),
  seq int not null,
  tool text not null,
  input jsonb not null,
  output jsonb not null,
  is_error boolean not null default false,
  at timestamptz not null default now(),
  primary key (run_id, seq)
);

create table if not exists readings (
  run_id uuid not null references agent_runs(id),
  document_id uuid not null references documents(id),
  doc_type text not null,
  unreadable_reason text,
  primary key (run_id, document_id)
);

create table if not exists facts (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references agent_runs(id),
  document_id uuid not null references documents(id),
  field text not null,
  value text not null,
  amount numeric,
  label text,
  page int,
  sheet text,
  cell text,
  excerpt text not null,
  created_at timestamptz not null default now()
);

-- A person's confirmation or correction. candidates_hash ties it to the exact evidence they saw.
create table if not exists confirmations (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references submissions(id),
  version int not null,
  field text not null,
  value text not null,
  amount numeric,
  source_document_id uuid references documents(id),
  reason text,
  candidates_hash text not null,
  actor_id text not null,
  created_at timestamptz not null default now()
);

create table if not exists recommendations (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references submissions(id),
  run_id uuid not null references agent_runs(id),
  version int not null,
  for_user_id text,
  basis_hash text not null,
  ruleset_version text not null,
  action text not null check (action in ('needs_info','quote','decline','refer')),
  rules jsonb not null,
  brief jsonb not null,
  broker_request jsonb,
  created_at timestamptz not null default now()
);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references submissions(id),
  direction text not null check (direction in ('out','in')),
  kind text not null check (kind in ('request','reply','decision')),
  subject text not null,
  body text not null,
  actor_id text not null,
  version int not null,
  created_at timestamptz not null default now()
);

create table if not exists decisions (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references submissions(id),
  version int not null,
  -- Both are null when the agents failed and a person decided from the confirmed facts alone.
  recommendation_id uuid references recommendations(id),
  action text not null check (action in ('quote','decline','refer')),
  agrees boolean,
  reason text not null,
  actor_id text not null,
  refer_to text,
  snapshot jsonb not null,
  created_at timestamptz not null default now()
);

alter table decisions alter column recommendation_id drop not null, alter column agrees drop not null;

-- Stand-in for Tarnfield's policy system.
create table if not exists policy_records (
  submission_id uuid primary key references submissions(id),
  policy_ref text not null,
  status text not null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists audit_events (
  id bigint generated always as identity primary key,
  submission_id uuid not null references submissions(id),
  version int not null,
  actor_id text not null,
  type text not null,
  detail jsonb not null default '{}',
  at timestamptz not null default now()
);
create index if not exists audit_by_submission on audit_events (submission_id, id);
create index if not exists runs_by_time on agent_runs (started_at);
create index if not exists docs_by_submission on documents (submission_id);
create index if not exists facts_by_document on facts (document_id);

create or replace function refuse_change() returns trigger language plpgsql as $$
begin raise exception '% is append-only', tg_table_name; end $$;
do $$ declare t text; begin
  foreach t in array array['documents','versions','facts','readings','run_steps','confirmations','recommendations','messages','decisions','audit_events'] loop
    execute format('drop trigger if exists append_only on %I', t);
    execute format('create trigger append_only before update or delete on %I for each row execute function refuse_change()', t);
  end loop;
end $$;
