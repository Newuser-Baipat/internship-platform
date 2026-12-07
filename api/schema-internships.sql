-- Run once in the Supabase project's SQL Editor.
-- The application stores its current state in one protected row. Only the
-- server-side service role key can read or change this table.
create table if not exists public.internship_state (
  id text primary key check (id = 'singleton'),
  data jsonb not null default '{"companies":[],"students":[],"posts":[],"applications":[],"sessions":[]}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.internship_state enable row level security;
revoke all on public.internship_state from anon, authenticated;
grant all on public.internship_state to service_role;

insert into public.internship_state (id)
values ('singleton')
on conflict (id) do nothing;

-- Private CV storage; files are accessed only by the server using the
-- service role key after checking the signed-in company's ownership.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('internship-cvs', 'internship-cvs', false, 2621440, array['application/pdf', 'image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set
  public = false,
  file_size_limit = 2621440,
  allowed_mime_types = array['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
