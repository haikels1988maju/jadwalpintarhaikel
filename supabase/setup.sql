-- Jalankan sekali di SQL Editor proyek Supabase baru/dedicated.
-- Tidak berisi password maupun secret key.
begin;

create table if not exists public.app_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table if not exists public.app_state (
  id integer primary key check (id = 1),
  state_json jsonb not null check (
    jsonb_typeof(state_json) = 'object'
    and state_json ?& array['classes','subjects','teachers','assignments','days','school']
    and jsonb_typeof(state_json->'classes') = 'array'
    and jsonb_typeof(state_json->'subjects') = 'array'
    and jsonb_typeof(state_json->'teachers') = 'array'
    and jsonb_typeof(state_json->'assignments') = 'array'
    and jsonb_typeof(state_json->'days') = 'array'
    and jsonb_typeof(state_json->'school') = 'object'
  ),
  revision bigint not null default 1 check (revision >= 1),
  updated_at timestamptz not null default now()
);

alter table public.app_admins enable row level security;
alter table public.app_state enable row level security;

-- Hak tulis hanya melalui user yang tercantum dalam allowlist admin.
-- Pengunjung hanya bisa membaca jadwal; tidak dapat mengubah atau menghapus.
revoke all on public.app_admins from anon, authenticated, public;
revoke all on public.app_state from anon, authenticated, public;
grant usage on schema public to anon, authenticated;
grant select on public.app_admins to authenticated;
grant select on public.app_state to anon, authenticated;
grant insert (id, state_json), update (state_json) on public.app_state to authenticated;

drop policy if exists admin_lookup_self on public.app_admins;
create policy admin_lookup_self on public.app_admins
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists public_read_schedule on public.app_state;
create policy public_read_schedule on public.app_state
  for select to anon, authenticated using (id = 1);

drop policy if exists admin_insert_schedule on public.app_state;
create policy admin_insert_schedule on public.app_state
  for insert to authenticated with check (
    id = 1 and exists (select 1 from public.app_admins a where a.user_id = (select auth.uid()))
  );

drop policy if exists admin_update_schedule on public.app_state;
create policy admin_update_schedule on public.app_state
  for update to authenticated
  using (id = 1 and exists (select 1 from public.app_admins a where a.user_id = (select auth.uid())))
  with check (id = 1 and exists (select 1 from public.app_admins a where a.user_id = (select auth.uid())));

-- Metadata versi dikelola database, bukan browser.
create or replace function public.jadwal_bump_revision()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists jadwal_revision_trigger on public.app_state;
create trigger jadwal_revision_trigger before update on public.app_state
  for each row execute function public.jadwal_bump_revision();

commit;

-- Setelah membuat akun di Authentication > Users:
-- edit UUID berikut, hapus tanda "--" pada dua baris, lalu jalankan.
-- insert into public.app_admins (user_id)
-- values ('GANTI_DENGAN_UUID_USER_ADMIN'::uuid) on conflict do nothing;

-- Alternatif: tambah baris app_admins melalui Table Editor dengan UUID user.
