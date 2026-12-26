-- WebOS 0001 — foundation (ADR-009). Forward-only; never edit after merge.
-- Runs as the owner role. The application connects as `webos_app`, which must already exist, is not
-- the owner and has no BYPASSRLS, so row-level security always applies to it.

create function webos_org() returns uuid language sql stable
  as $$ select nullif(current_setting('app.org_id', true), '')::uuid $$;
create function webos_refuse_change() returns trigger language plpgsql
  as $$ begin raise exception '% is append-only', tg_table_name; end $$;

create table org (
  org_id     uuid primary key,
  name       text not null check (length(name) between 1 and 120)
);
create table member (
  org_id       uuid not null references org,
  principal_id text not null check (principal_id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  display_name text not null,
  role         text not null check (role in ('admin', 'operator', 'reviewer', 'viewer')),
  primary key (org_id, principal_id)
);
create table project (
  org_id              uuid not null references org,
  id                  uuid not null default gen_random_uuid(),
  name                text not null,
  source_url          text not null check (source_url ~ '^https?://' and source_url !~ '^https?://[^/]*@'),
  authorization_basis text not null check (authorization_basis in ('owner', 'written_consent', 'contract')),
  authorization_note  text not null check (length(authorization_note) >= 5),
  created_by          text not null,
  created_at          timestamptz not null default now(),
  primary key (org_id, id)
);
create table extraction_run (
  org_id      uuid not null,
  id          uuid not null default gen_random_uuid(),
  project_id  uuid not null,
  adapter     text not null,
  max_pages   int not null check (max_pages between 1 and 500),
  status      text not null default 'running' check (status in ('running', 'succeeded', 'failed', 'cancelled')),
  progress    jsonb,
  error       text,
  snapshot_id uuid,
  started_by  text not null,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  primary key (org_id, id),
  foreign key (org_id, project_id) references project (org_id, id),
  check ((status = 'running') = (finished_at is null)),
  check ((status = 'succeeded') = (snapshot_id is not null))
);
-- One extraction at a time per website, whatever the number of clicks or API processes.
create unique index extraction_run_one_live on extraction_run (org_id, project_id) where status = 'running';
create index extraction_run_project on extraction_run (org_id, project_id, started_at desc);

-- A snapshot is what the website looked like at one moment. It is never edited: people's decisions
-- are separate rows, so the evidence and the judgement about it cannot be confused.
create table snapshot (
  org_id        uuid not null,
  id            uuid not null,
  project_id    uuid not null,
  adapter       text not null,
  profile       text not null,
  content_hash  text not null check (content_hash ~ '^sha256:[0-9a-f]{64}$'),
  document_hash text not null check (document_hash ~ '^sha256:[0-9a-f]{64}$'),
  document      jsonb not null,
  stats         jsonb not null,
  valid         boolean not null,
  validation    jsonb not null,
  created_at    timestamptz not null default now(),
  primary key (org_id, id),
  foreign key (org_id, project_id) references project (org_id, id),
  check (document #>> '{manifest,snapshotId}' = id::text),
  check (document #>> '{manifest,projectId}' = project_id::text)
);
create index snapshot_project on snapshot (org_id, project_id, created_at desc);
alter table extraction_run add foreign key (org_id, snapshot_id) references snapshot (org_id, id);

create table review (
  org_id       uuid not null,
  seq          bigint generated always as identity,
  snapshot_id  uuid not null,
  target_id    text not null,
  decision     text not null check (decision in ('approved', 'rejected', 'corrected', 'accepted_loss', 'needs_work')),
  correction   text,
  note         text,
  principal_id text not null,
  at           timestamptz not null default now(),
  primary key (org_id, seq),
  foreign key (org_id, snapshot_id) references snapshot (org_id, id),
  check ((decision = 'corrected') = (correction is not null)),
  check (decision not in ('rejected', 'accepted_loss', 'needs_work') or note is not null)
);
create index review_target on review (org_id, snapshot_id, target_id, seq desc);

create table acceptance (
  org_id        uuid not null,
  snapshot_id   uuid not null,
  document_hash text not null,
  note          text not null,
  principal_id  text not null,
  at            timestamptz not null default now(),
  primary key (org_id, snapshot_id),
  foreign key (org_id, snapshot_id) references snapshot (org_id, id)
);
-- The API checks the open decisions; the database makes sure an invalid document can never be accepted.
create function webos_check_acceptance() returns trigger language plpgsql as $$
begin
  perform 1 from snapshot s where s.org_id = new.org_id and s.id = new.snapshot_id
    and s.valid and s.document_hash = new.document_hash;
  if not found then raise exception 'acceptance refused: the snapshot is invalid or is another document'; end if;
  return new;
end $$;
create trigger acceptance_check before insert on acceptance for each row execute function webos_check_acceptance();

create table audit_event (
  org_id       uuid not null,
  event_id     uuid not null default gen_random_uuid(),
  at           timestamptz not null default now(),
  principal_id text not null,
  request_id   text not null,
  action       text not null,
  resource     jsonb not null,
  outcome      text not null check (outcome in ('allowed', 'denied')),
  primary key (org_id, event_id)
);
create index audit_event_at on audit_event (org_id, at desc);

do $$
declare t text;
begin
  foreach t in array array['org', 'member', 'project', 'extraction_run', 'snapshot', 'review', 'acceptance', 'audit_event'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant on %I using (org_id = webos_org()) with check (org_id = webos_org())', t);
    execute format('revoke all on %I from public', t);
  end loop;
  foreach t in array array['snapshot', 'review', 'acceptance', 'audit_event'] loop
    execute format('create trigger no_change before update or delete or truncate on %I for each statement execute function webos_refuse_change()', t);
  end loop;
end $$;
grant select on org, member to webos_app;
grant select, insert on project, snapshot, review, acceptance, audit_event, extraction_run to webos_app;
grant update (status, progress, error, snapshot_id, finished_at) on extraction_run to webos_app;

-- A run belongs to one API process. After a restart nobody is working on it any more.
-- SECURITY DEFINER cannot see through FORCE RLS either, so it walks the organizations one by one.
create function webos_fail_orphan_runs() returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare o uuid; n int := 0; k int;
begin
  for o in select unnest(webos_org_ids()) loop
    perform set_config('app.org_id', o::text, true);
    update extraction_run set status = 'failed', error = 'Máy chủ khởi động lại khi đang chạy', finished_at = now() where status = 'running';
    get diagnostics k = row_count; n := n + k;
  end loop;
  perform set_config('app.org_id', '', true);
  return n;
end $$;
-- The list of organizations, readable by the owner only.
create table org_index (org_id uuid primary key);
revoke all on org_index from public;
create function webos_org_ids() returns uuid[] language sql security definer set search_path = public, pg_temp
  as $$ select coalesce(array_agg(org_id), '{}') from org_index $$;
create function webos_index_org() returns trigger language plpgsql security definer set search_path = public, pg_temp
  as $$ begin insert into org_index values (new.org_id); return new; end $$;
create trigger org_indexed after insert on org for each row execute function webos_index_org();
revoke all on function webos_fail_orphan_runs(), webos_org_ids(), webos_index_org() from public;
grant execute on function webos_fail_orphan_runs() to webos_app;
