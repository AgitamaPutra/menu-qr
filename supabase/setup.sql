-- Jalankan di SQL Editor setelah membuat pengguna di Authentication.
begin;
create table if not exists public.menu_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.menu_admins enable row level security;
revoke all on public.menu_admins from anon, authenticated, public;
grant select on public.menu_admins to authenticated;
drop policy if exists "Baca akses sendiri" on public.menu_admins;
create policy "Baca akses sendiri" on public.menu_admins
  for select to authenticated using ((select auth.uid()) = user_id);

do $$
declare
  admin_email text := 'GANTI_DENGAN_EMAIL_ADMIN';
  admin_id uuid;
begin
  select id into admin_id from auth.users
    where lower(email) = lower(trim(admin_email)) and email_confirmed_at is not null;
  if admin_id is null then
    raise exception 'Buat dan konfirmasi akun admin, kemudian ganti alamat email di setup.sql.';
  end if;
  insert into public.menu_admins (user_id) values (admin_id) on conflict do nothing;
end $$;
commit;
