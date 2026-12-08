-- ============================================================================
--  Portal Jawatan Kosong MDPP  -  Supabase schema
--  Run the WHOLE file once in:  Supabase Dashboard > SQL Editor > New query > Run
--  Safe to re-run (uses IF NOT EXISTS / CREATE OR REPLACE).
--
--  Security model
--    * The browser only holds the public (publishable/anon) key.
--    * Applicants can NOT read or write the `permohonan` table directly.
--      They can only call two functions: hantar_permohonan() and semak_status().
--    * Uploaded documents go to a PRIVATE bucket: anyone may upload, nobody
--      (except you, via the dashboard) may list / download.
-- ============================================================================

-- ---------- 1. Tables -------------------------------------------------------

create table if not exists public.iklan (
  id           bigint generated always as identity primary key,
  bil          text    not null,              -- e.g. '02/2026'
  tajuk        text    not null default 'Iklan Kekosongan Jawatan',
  tarikh_buka  date    not null,
  tarikh_tutup date    not null,              -- applications accepted until end of this day (Malaysia time)
  aktif        boolean not null default true,
  created_at   timestamptz not null default now()
);

create table if not exists public.jawatan (
  kod         text primary key,               -- e.g. 'N29'
  tajuk       text    not null,
  gred        text    not null,               -- e.g. 'Gred N29'
  kumpulan    text    not null,
  taraf       text    not null,               -- 'Tetap' | 'Kontrak (CFS)'
  kekosongan  int     not null check (kekosongan >= 0),
  gaji        text    not null,
  jabatan     text    not null,
  syarat      text[]  not null default '{}',
  tugas       text    not null default '',
  susunan     int     not null default 0,
  aktif       boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.permohonan (
  id             uuid primary key default gen_random_uuid(),
  ref_no         text not null unique,
  iklan_id       bigint not null references public.iklan(id),
  submission_id  uuid   not null,
  -- jawatan
  jawatan_1      text not null references public.jawatan(kod),
  jawatan_2      text references public.jawatan(kod),
  -- peribadi
  nama           text not null,
  ic             text not null check (ic ~ '^[0-9]{12}$'),
  tarikh_lahir   date not null,
  jantina        text not null check (jantina in ('Lelaki','Perempuan')),
  negeri_lahir   text not null,
  telefon        text not null,
  emel           text not null,
  alamat         text not null,
  lesen          text[] not null default '{}',
  status_awam    text not null,
  -- akademik
  spm_tahun      int  not null,
  spm_bm         text not null,
  spm_sejarah    text not null,
  spm_lain       jsonb not null default '[]',
  ipt_tahap      text,
  ipt_nama       text,
  ipt_bidang     text,
  ipt_cgpa       text,
  -- pengalaman & dokumen
  pengalaman     jsonb not null default '[]',
  dokumen        jsonb not null default '{}',   -- storage paths in bucket 'dokumen'
  -- pengurusan: status is internal progress; keputusan is the applicant-visible decision.
  status   text not null default 'DALAM PROSES TAPISAN',
                 check (status in ('PERMOHONAN DITERIMA','DALAM PROSES TAPISAN',
                                   'DIPANGGIL TEMU DUGA','DITAWARKAN','TIDAK BERJAYA')),
  keputusan      boolean default null,         -- NULL = pending, TRUE = accepted, FALSE = rejected
  catatan        text not null default '',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  -- one application per person per advertisement
  constraint permohonan_ic_iklan_key unique (ic, iklan_id)
);

-- Add the decision field once and preserve clear past decisions on existing projects.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public'
       and table_name = 'permohonan'
       and column_name = 'keputusan'
  ) then
    alter table public.permohonan add column keputusan boolean;
    update public.permohonan
       set keputusan = case
         when status = 'DITAWARKAN' then true
         when status = 'TIDAK BERJAYA' then false
         else null
       end;
  end if;
end $$;
alter table public.permohonan alter column status set default 'DALAM PROSES TAPISAN';
comment on column public.permohonan.keputusan is
  'NULL means under review; TRUE means accepted; FALSE means rejected.';

create table if not exists public.interview_email_log (
  event_key      text primary key,
  application_id uuid not null references public.permohonan(id) on delete cascade,
  status         text not null check (status in ('sending','sent','failed')),
  attempt_count  int not null default 1,
  sent_at        timestamptz,
  last_error     text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists permohonan_status_idx  on public.permohonan (status);
create index if not exists permohonan_created_idx on public.permohonan (created_at desc);

create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

drop trigger if exists permohonan_updated_at on public.permohonan;
create trigger permohonan_updated_at before update on public.permohonan
  for each row execute function public.set_updated_at();

-- ---------- 2. Row Level Security ------------------------------------------

alter table public.iklan      enable row level security;
alter table public.jawatan    enable row level security;
alter table public.permohonan enable row level security;
alter table public.interview_email_log enable row level security;

-- Public may only READ active adverts & active positions.
drop policy if exists "public read iklan"   on public.iklan;
drop policy if exists "public read jawatan" on public.jawatan;
create policy "public read iklan"   on public.iklan   for select to anon, authenticated using (aktif);
create policy "public read jawatan" on public.jawatan for select to anon, authenticated using (aktif);

-- permohonan: NO policies for anon/authenticated  =>  no direct access at all.
revoke all on public.permohonan from anon, authenticated;
revoke all on public.interview_email_log from public, anon, authenticated;
grant all on public.interview_email_log to service_role;
revoke all on public.iklan, public.jawatan from anon, authenticated;
grant select on public.iklan, public.jawatan to anon, authenticated;

-- ---------- 3. Submit an application  (called from the browser) -------------

create or replace function public.hantar_permohonan(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, storage, pg_temp
as $$
declare
  v_iklan     public.iklan%rowtype;
  v_ic        text := btrim(coalesce(p->>'ic',''));
  v_nama      text := upper(btrim(coalesce(p->>'nama','')));
  v_tel       text := regexp_replace(coalesce(p->>'telefon',''), '[^0-9]', '', 'g');
  v_emel      text := lower(btrim(coalesce(p->>'emel','')));
  v_alamat    text := btrim(coalesce(p->>'alamat',''));
  v_sub       uuid;
  v_dob       date;
  v_yy        int;
  v_century   int;
  v_j1        public.jawatan%rowtype;
  v_j2        text := nullif(btrim(coalesce(p->>'jawatan_2','')), '');
  v_jantina   text;
  v_lesen     text[];
  v_doc       jsonb := coalesce(p->'dokumen', '{}'::jsonb);
  v_key       text;
  v_path      text;
  v_ref       text;
  v_row       public.permohonan%rowtype;
begin
  -- advert must be open (until the end of the closing day, Malaysia time)
  select * into v_iklan from public.iklan
   where aktif
     and tarikh_buka <= (now() at time zone 'Asia/Kuala_Lumpur')::date
     and now() < ((tarikh_tutup + 1)::timestamp at time zone 'Asia/Kuala_Lumpur')
   order by tarikh_tutup desc limit 1;
  if not found then raise exception 'ERR_TUTUP'; end if;

  -- submission id (used as the upload folder)
  begin v_sub := (p->>'submission_id')::uuid;
  exception when others then raise exception 'ERR_DATA'; end;

  -- basic required fields + sane length limits
  if v_nama = '' or length(v_nama) > 150
     or v_alamat = '' or length(v_alamat) > 500
     or length(coalesce(p->>'negeri_lahir','')) not between 1 and 50
     or length(coalesce(p->>'status_awam','')) not between 1 and 80
     or length(coalesce(p->>'ipt_tahap','')) > 80
     or length(coalesce(p->>'ipt_nama','')) > 150
     or length(coalesce(p->>'ipt_bidang','')) > 150
     or length(coalesce(p->>'ipt_cgpa','')) > 20
  then raise exception 'ERR_DATA'; end if;

  if v_emel !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_emel) > 150 then raise exception 'ERR_EMEL'; end if;

  -- phone: accept 01x..., 601x... -> normalise to 01x...
  if v_tel like '60%' then v_tel := substr(v_tel, 2); end if;
  if v_tel !~ '^01[0-9]{8,9}$' then raise exception 'ERR_TEL'; end if;

  -- IC -> date of birth + gender (never trust the browser for these)
  if v_ic !~ '^[0-9]{12}$' then raise exception 'ERR_IC'; end if;
  v_yy := substr(v_ic,1,2)::int;
  v_century := case when v_yy > (extract(year from now() at time zone 'Asia/Kuala_Lumpur')::int % 100)
                    then 1900 else 2000 end;
  begin
    v_dob := make_date(v_century + v_yy, substr(v_ic,3,2)::int, substr(v_ic,5,2)::int);
  exception when others then raise exception 'ERR_IC'; end;
  v_jantina := case when substr(v_ic,12,1)::int % 2 = 1 then 'Lelaki' else 'Perempuan' end;

  -- minimum age 18 on closing date
  if age(v_iklan.tarikh_tutup, v_dob) < interval '18 years' then raise exception 'ERR_UMUR'; end if;

  -- SPM: Bahasa Melayu must be a credit (A/B/C)
  if coalesce(p->>'spm_bm','') not in ('A','B','C') then raise exception 'ERR_BM'; end if;
  if coalesce(p->>'spm_sejarah','') not in ('A','B','C','D','G') then raise exception 'ERR_DATA'; end if;
  if (p->>'spm_tahun') !~ '^[0-9]{4}$'
     or (p->>'spm_tahun')::int not between 1960 and extract(year from now())::int
  then raise exception 'ERR_DATA'; end if;

  -- positions
  select * into v_j1 from public.jawatan where kod = p->>'jawatan_1' and aktif;
  if not found then raise exception 'ERR_JAWATAN'; end if;
  if v_j2 is not null then
    if v_j2 = v_j1.kod or not exists (select 1 from public.jawatan where kod = v_j2 and aktif)
    then raise exception 'ERR_JAWATAN'; end if;
  end if;

  -- driving licences (whitelist)
  select coalesce(array_agg(x), '{}') into v_lesen
    from jsonb_array_elements_text(coalesce(p->'lesen','[]'::jsonb)) x
   where x in ('B2','B','D','E','GDL');

  -- JSON arrays: must be arrays and not huge
  if jsonb_typeof(coalesce(p->'spm_lain','[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p->'spm_lain','[]'::jsonb)) > 25
     or jsonb_typeof(coalesce(p->'pengalaman','[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p->'pengalaman','[]'::jsonb)) > 15
     or length(coalesce(p->'spm_lain','[]'::jsonb)::text) > 4000
     or length(coalesce(p->'pengalaman','[]'::jsonb)::text) > 6000
  then raise exception 'ERR_DATA'; end if;

  -- documents: must live in <submission_id>/ and really exist in storage
  foreach v_key in array array['ic','sijil','gambar'] loop
    v_path := v_doc->>v_key;
    if v_path is null or left(v_path, 37) <> v_sub::text || '/'
       or not exists (select 1 from storage.objects o where o.bucket_id = 'dokumen' and o.name = v_path)
    then raise exception 'ERR_DOKUMEN'; end if;
  end loop;
  v_path := v_doc->>'resume';
  if v_path is not null and (left(v_path, 37) <> v_sub::text || '/'
       or not exists (select 1 from storage.objects o where o.bucket_id = 'dokumen' and o.name = v_path))
  then raise exception 'ERR_DOKUMEN'; end if;

  -- already applied?
  if exists (select 1 from public.permohonan where ic = v_ic and iklan_id = v_iklan.id)
  then raise exception 'ERR_DUPLIKAT'; end if;

  -- random, non-guessable reference number
  loop
    v_ref := 'MDPP-' || extract(year from now() at time zone 'Asia/Kuala_Lumpur')::int || '-'
             || upper(substr(replace(gen_random_uuid()::text,'-',''), 1, 8));
    exit when not exists (select 1 from public.permohonan where ref_no = v_ref);
  end loop;

  begin
    insert into public.permohonan (
      ref_no, iklan_id, submission_id, jawatan_1, jawatan_2,
      nama, ic, tarikh_lahir, jantina, negeri_lahir, telefon, emel, alamat, lesen, status_awam,
      spm_tahun, spm_bm, spm_sejarah, spm_lain,
      ipt_tahap, ipt_nama, ipt_bidang, ipt_cgpa,
      pengalaman, dokumen, catatan
    ) values (
      v_ref, v_iklan.id, v_sub, v_j1.kod, v_j2,
      v_nama, v_ic, v_dob, v_jantina, p->>'negeri_lahir', v_tel, v_emel, v_alamat, v_lesen, p->>'status_awam',
      (p->>'spm_tahun')::int, p->>'spm_bm', p->>'spm_sejarah', coalesce(p->'spm_lain','[]'::jsonb),
      nullif(btrim(p->>'ipt_tahap'),''), nullif(btrim(p->>'ipt_nama'),''),
      nullif(btrim(p->>'ipt_bidang'),''), nullif(btrim(p->>'ipt_cgpa'),''),
      coalesce(p->'pengalaman','[]'::jsonb), v_doc,
      'Permohonan anda telah direkodkan dalam Sistem e-Perjawatan MDPP. Sila semak status permohonan secara berkala.'
    ) returning * into v_row;
  exception when unique_violation then
    raise exception 'ERR_DUPLIKAT';
  end;

  return jsonb_build_object(
    'ref_no',       v_row.ref_no,
    'tarikh_hantar', v_row.created_at,
    'jawatan',      v_j1.tajuk || ' (' || v_j1.gred || ')'
  );
end $$;

-- ---------- 4. Check status  (needs BOTH IC and reference number) -----------

create or replace function public.semak_status(p_ic text, p_ref text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare r record;
begin
  select pm.ref_no, pm.nama,
         case
           when pm.keputusan is true then 'Permohonan diterima'
           when pm.keputusan is false then 'Permohonan ditolak'
           when pm.status = 'DIPANGGIL TEMU DUGA' then 'Dipanggil temu duga'
           else 'Permohonan sedang diproses'
         end as status,
         pm.catatan, pm.created_at,
         j.tajuk || ' (' || j.gred || ')' as jawatan
    into r
    from public.permohonan pm
    join public.jawatan j on j.kod = pm.jawatan_1
   where pm.ic = btrim(coalesce(p_ic,''))
     and pm.ref_no = upper(btrim(coalesce(p_ref,'')));
  if not found then return null; end if;
  return jsonb_build_object(
    'ref_no', r.ref_no, 'nama', r.nama, 'jawatan', r.jawatan,
    'tarikh_mohon', r.created_at, 'status', r.status, 'catatan', r.catatan);
end $$;

revoke all on function public.hantar_permohonan(jsonb) from public;
revoke all on function public.semak_status(text, text) from public;
grant execute on function public.hantar_permohonan(jsonb) to anon, authenticated;
grant execute on function public.semak_status(text, text) to anon, authenticated;

create or replace function public.claim_interview_email(p_event_key text, p_application_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_claimed boolean := false;
begin
  insert into public.interview_email_log (event_key, application_id, status)
  values (p_event_key, p_application_id, 'sending')
  on conflict (event_key) do update
     set status = 'sending',
         attempt_count = public.interview_email_log.attempt_count + 1,
         last_error = null,
         updated_at = now()
   where public.interview_email_log.status = 'failed'
      or (public.interview_email_log.status = 'sending'
          and public.interview_email_log.updated_at < now() - interval '10 minutes')
  returning true into v_claimed;
  return coalesce(v_claimed, false);
end $$;

revoke all on function public.claim_interview_email(text, uuid) from public, anon, authenticated;
grant execute on function public.claim_interview_email(text, uuid) to service_role;

-- ---------- 5. Private storage bucket for documents -------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dokumen', 'dokumen', false, 5242880,
        array['application/pdf','image/jpeg','image/png'])
on conflict (id) do update
  set public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['application/pdf','image/jpeg','image/png'];

-- Anyone may UPLOAD (insert) into  dokumen/<uuid>/<file>  -- nobody may read/list/overwrite/delete.
drop policy if exists "dokumen upload only" on storage.objects;
create policy "dokumen upload only" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'dokumen'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(ic|sijil|gambar|resume)\.(pdf|jpg|png)$'
  );
