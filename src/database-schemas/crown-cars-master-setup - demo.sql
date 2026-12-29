-- ============================================================
-- CROWN CARS — TRANSPORT MANAGEMENT SYSTEM
-- MASTER DATABASE SETUP SCRIPT (COMBINED — v2)
-- Replaces both crown-cars-master-setup.sql + crown-cars-additions.sql
-- Run this ONCE in a fresh Supabase project for each new client
-- Last updated: May 2026
-- ============================================================

-- ============================================================
-- 1. TABLES
-- All foreign keys use ON DELETE SET NULL to prevent data loss
-- if an auth user is accidentally deleted
-- ============================================================

-- ── ROUTES ──────────────────────────────────────────────────
create table public.routes (
  id                  text primary key,
  user_id             uuid references auth.users(id) on delete set null,
  number              text,
  name                text,
  po_number           text,
  school              text,
  primary_driver_id   text,
  primary_pa_id       text,
  daily_rate          numeric default 0,
  driver_daily_rate   numeric default 0,
  pa_daily_rate       numeric default 0,
  pa_pay_rate         numeric default 0,
  rate_bands          jsonb default '[]',
  operational_days    jsonb default '[1,2,3,4,5]',
  active              boolean default true,
  suspended           boolean default false,
  contract_start      text,
  contract_end        text,
  documents           jsonb default '[]',
  notes               text,
  created_at          bigint
);

-- ── INVOICES ────────────────────────────────────────────────
create table public.invoices (
  id                  text primary key,
  user_id             uuid references auth.users(id) on delete set null,
  invoice_number      text,
  po_number           text,
  invoice_date        text,
  month               integer,
  year                integer,
  route_number        text,
  route_name          text,
  days_worked         numeric default 0,
  unit_price          numeric default 0,
  net_total           numeric default 0,
  vat                 numeric default 0,
  total               numeric default 0,
  status              text default 'unpaid',
  paid_amount         numeric default 0,
  remittance_id       text,
  file_name           text,
  is_revised          boolean default false,
  revised_by          text,
  revision_note       text,
  original_invoice_id text,
  notes               text default '',
  created_at          bigint
);

-- ── STAFF ───────────────────────────────────────────────────
create table public.staff (
  id            text primary key,
  user_id       uuid references auth.users(id) on delete set null,
  name          text,
  short_name    text,
  type          text,
  phone         text,
  email         text,
  date_of_birth text,
  nationality   text,
  status        text default 'active',
  address       text,
  bank_name     text,
  account_no    text,
  sort_code     text,
  notes         text,
  documents     jsonb default '[]',
  created_at    bigint
);

-- ── PAYMENTS ────────────────────────────────────────────────
create table public.payments (
  id              text primary key,
  user_id         uuid references auth.users(id) on delete set null,
  staff_id        text,
  amount          numeric,
  date            text,
  type            text,
  month           integer,
  year            integer,
  reference       text,
  notes           text,
  allocation_ids  jsonb default '[]',
  period_month    integer,
  period_year     integer,
  is_external     boolean default false,
  external_name   text,
  created_at      bigint
);

-- ── REMITTANCES ─────────────────────────────────────────────
create table public.remittances (
  id             text primary key,
  user_id        uuid references auth.users(id) on delete set null,
  payment_number text,
  total          numeric,
  payment_date   text,
  items          jsonb,
  file_name      text,
  created_at     bigint
);

-- ── SETTINGS ────────────────────────────────────────────────
create table public.settings (
  id      text primary key,
  user_id uuid references auth.users(id) on delete set null,
  data    jsonb
);

-- ── ALLOCATIONS ─────────────────────────────────────────────
create table public.allocations (
  id               text primary key,
  user_id          uuid references auth.users(id) on delete set null,
  route_id         text,
  route_number     text,
  route_name       text,
  month            integer,
  year             integer,
  total_days       integer default 0,
  regular_staff_id text,
  regular_days     integer default 0,
  regular_rate     numeric default 0,
  regular_amount   numeric default 0,
  temp_staff_id    text,
  temp_staff_name  text,
  temp_days        integer default 0,
  temp_rate        numeric default 0,
  temp_amount      numeric default 0,
  cover_entries    jsonb default '[]',
  absence_reason   text,
  notes            text,
  created_at       bigint
);

-- ── PO HISTORY ──────────────────────────────────────────────
create table public.po_history (
  id           text primary key,
  user_id      uuid references auth.users(id) on delete set null,
  route_id     text,
  route_number text,
  po_number    text,
  start_date   text,
  end_date     text,
  notes        text,
  created_at   bigint
);

-- ── AUDIT LOG ───────────────────────────────────────────────
create table public.audit_log (
  id           text primary key,
  user_id      uuid references auth.users(id) on delete set null,
  action       text,
  entity       text,
  entity_id    text,
  entity_label text,
  changes      jsonb,
  created_at   bigint
);

-- ── CHILDREN ────────────────────────────────────────────────
create table public.children (
  id                text primary key,
  user_id           uuid references auth.users(id) on delete set null,
  route_id          text,
  route_number      text,
  first_name        text,
  last_name         text,
  date_of_birth     text,
  school_name       text,
  school_address    text,
  travel_days       jsonb default '[1,2,3,4,5]',
  am_pickup_time    text,
  pm_pickup_time    text,
  pickup_addresses  jsonb default '[]',
  dropoff_address   text,
  am_only           boolean default false,
  pm_only           boolean default false,
  afterschool_clubs jsonb default '[]',
  requires_pa       boolean default false,
  pa_requirements   text,
  parent_contacts   jsonb default '[]',
  care_plan_notes   text,
  medical_notes     text,
  status            text default 'active',
  start_date        text,
  end_date          text,
  documents         jsonb default '[]',
  notes             text,
  created_at        bigint
);

-- ── ATTENDANCE ──────────────────────────────────────────────
create table public.attendance (
  id                   text primary key,
  user_id              uuid references auth.users(id) on delete set null,
  month                integer,
  year                 integer,
  date                 text,
  route_id             text,
  route_number         text,
  status               text default 'ran',
  days_value           numeric default 1,
  is_split_run         boolean default false,
  am_driver_id         text,
  am_driver_name       text,
  pm_driver_id         text,
  pm_driver_name       text,
  am_pa_id             text,
  am_pa_name           text,
  pm_pa_id             text,
  pm_pa_name           text,
  driver_id            text,
  driver_name          text,
  is_cover_driver      boolean default false,
  is_external_driver   boolean default false,
  external_driver_name text,
  is_external_pa       boolean default false,
  external_pa_name     text,
  pa_id                text,
  pa_name              text,
  is_cover_pa          boolean default false,
  children_attendance  jsonb default '[]',
  no_run_reason        text,
  notes                text,
  created_at           bigint
);

create index if not exists attendance_month_year
  on public.attendance(user_id, year, month);

-- ── SCHOOL HOLIDAYS ─────────────────────────────────────────
create table public.school_holidays (
  id         text primary key,
  user_id    uuid references auth.users(id) on delete set null,
  date       text,
  label      text,
  type       text,
  all_routes boolean default true,
  route_ids  jsonb default '[]',
  month      integer,
  year       integer,
  created_at bigint
);

-- ── STAFF LICENCES (compliance) ─────────────────────────────
create table public.staff_licences (
  id                     text primary key,
  user_id                uuid references auth.users(id) on delete set null,
  staff_id               text,
  authority              text,
  driver_licence_number  text,
  driver_licence_expiry  text,
  vehicle_make           text,
  vehicle_model          text,
  vehicle_colour         text,
  vehicle_registration   text,
  vehicle_licence_number text,
  vehicle_licence_expiry text,
  insurance_expiry       text,
  documents              jsonb default '[]',
  notes                  text,
  created_at             bigint
);

-- ── STAFF TRAINING (compliance) ─────────────────────────────
create table public.staff_training (
  id              text primary key,
  user_id         uuid references auth.users(id) on delete set null,
  staff_id        text,
  training_type   text,
  renewal_years   integer default 3,
  completed_date  text,
  expiry_date     text,
  certificate_url text,
  notes           text,
  created_at      bigint
);

-- ── STAFF PORTAL TOKENS (driver invoice portal) ─────────────
create table public.staff_portal_tokens (
  id         text primary key,
  user_id    uuid references auth.users(id) on delete set null,
  staff_id   text,
  staff_name text,
  token      text unique,
  active     boolean default true,
  created_at bigint
);

-- ── STAFF INVOICE SUBMISSIONS (driver portal) ───────────────
create table public.staff_invoice_submissions (
  id               text primary key,
  user_id          uuid references auth.users(id) on delete set null,
  token_id         text,
  staff_id         text,
  staff_name       text,
  month            integer,
  year             integer,
  route_entries    jsonb default '[]',
  cover_entries    jsonb default '[]',
  days_confirmed   numeric,
  invoice_number   text,
  invoice_amount   numeric,
  period_from      text,
  period_to        text,
  signature_name   text,
  signature_date   text,
  notes            text,
  status           text default 'submitted',
  submitted_at     bigint,
  approved_at      bigint,
  payment_id       text,
  created_at       bigint
);

-- ── STAFF APPLICATIONS (public application form) ────────────
create table public.staff_applications (
  id                    text primary key,
  target_user_id        uuid references auth.users(id) on delete set null,
  position_type         text,
  full_name             text,
  email                 text,
  phone                 text,
  current_address       text,
  previous_address      text,
  ni_number             text,
  nationality           text,
  has_uk_driving_licence boolean default false,
  requires_work_permit  boolean default false,
  work_permit_number    text,
  work_permit_doc_url   text,
  has_convictions       boolean default false,
  conviction_details    text,
  dbs_registered        boolean default false,
  dbs_name              text,
  dbs_dob               text,
  dbs_cert_number       text,
  dbs_update_id         text,
  applicant_refs        jsonb default '[]',
  declaration_agreed    boolean default false,
  declaration_name      text,
  declaration_date      text,
  status                text default 'pending',
  admin_notes           text,
  created_at            bigint
);

-- ── WORKSPACE MEMBERS (multi-user access) ───────────────────
-- Note: CASCADE is intentional here — if either user is deleted,
-- the membership row should also be removed
create table public.workspace_members (
  id             uuid primary key default gen_random_uuid(),
  owner_user_id  uuid not null references auth.users(id) on delete cascade,
  member_user_id uuid references auth.users(id) on delete cascade,
  member_email   text not null,
  role           text default 'member',
  created_at     bigint,
  unique(owner_user_id, member_email)
);


-- ============================================================
-- 2. ROW LEVEL SECURITY — ENABLE ON ALL TABLES
-- ============================================================

alter table public.routes                    enable row level security;
alter table public.invoices                  enable row level security;
alter table public.staff                     enable row level security;
alter table public.payments                  enable row level security;
alter table public.remittances               enable row level security;
alter table public.settings                  enable row level security;
alter table public.allocations               enable row level security;
alter table public.po_history                enable row level security;
alter table public.audit_log                 enable row level security;
alter table public.children                  enable row level security;
alter table public.attendance                enable row level security;
alter table public.school_holidays           enable row level security;
alter table public.staff_licences            enable row level security;
alter table public.staff_training            enable row level security;
alter table public.staff_portal_tokens       enable row level security;
alter table public.staff_invoice_submissions enable row level security;
alter table public.staff_applications        enable row level security;
alter table public.workspace_members         enable row level security;


-- ============================================================
-- 3. WORKSPACE MEMBER HELPER FUNCTION
-- Returns true if the calling user is a member of owner_id's workspace
-- Used by all RLS policies below
-- ============================================================

create or replace function public.is_workspace_member(owner_id uuid)
returns boolean
language sql
security definer
stable
as $$
  select exists (
    select 1 from public.workspace_members
    where owner_user_id = owner_id
    and member_email = (auth.jwt() ->> 'email')
  );
$$;

-- ============================================================
-- 4. RLS POLICIES
-- Single "data_access" policy per table covers all operations.
-- This avoids the policy conflict bug caused by multiple
-- overlapping policies (select/insert/update/delete separately).
-- ============================================================

-- ── Data tables (owner + workspace member) ──────────────────

create policy "data_access" on public.routes
  for all to authenticated
  using (user_id = auth.uid() or is_workspace_member(user_id))
  with check (user_id = auth.uid() or is_workspace_member(user_id));

create policy "data_access" on public.invoices
  for all to authenticated
  using (user_id = auth.uid() or is_workspace_member(user_id))
  with check (user_id = auth.uid() or is_workspace_member(user_id));

create policy "data_access" on public.staff
  for all to authenticated
  using (user_id = auth.uid() or is_workspace_member(user_id))
  with check (user_id = auth.uid() or is_workspace_member(user_id));

create policy "data_access" on public.payments
  for all to authenticated
  using (user_id = auth.uid() or is_workspace_member(user_id))
  with check (user_id = auth.uid() or is_workspace_member(user_id));

create policy "data_access" on public.remittances
  for all to authenticated
  using (user_id = auth.uid() or is_workspace_member(user_id))
  with check (user_id = auth.uid() or is_workspace_member(user_id));

create policy "data_access" on public.settings
  for all to authenticated
  using (user_id = auth.uid() or is_workspace_member(user_id))
  with check (user_id = auth.uid() or is_workspace_member(user_id));

create policy "data_access" on public.allocations
  for all to authenticated
  using (user_id = auth.uid() or is_workspace_member(user_id))
  with check (user_id = auth.uid() or is_workspace_member(user_id));

create policy "data_access" on public.po_history
  for all to authenticated
  using (user_id = auth.uid() or is_workspace_member(user_id))
  with check (user_id = auth.uid() or is_workspace_member(user_id));

create policy "data_access" on public.audit_log
  for all to authenticated
  using (user_id = auth.uid() or is_workspace_member(user_id))
  with check (user_id = auth.uid() or is_workspace_member(user_id));

create policy "data_access" on public.children
  for all to authenticated
  using (user_id = auth.uid() or is_workspace_member(user_id))
  with check (user_id = auth.uid() or is_workspace_member(user_id));

create policy "data_access" on public.attendance
  for all to authenticated
  using (user_id = auth.uid() or is_workspace_member(user_id))
  with check (user_id = auth.uid() or is_workspace_member(user_id));

create policy "data_access" on public.school_holidays
  for all to authenticated
  using (user_id = auth.uid() or is_workspace_member(user_id))
  with check (user_id = auth.uid() or is_workspace_member(user_id));

create policy "data_access" on public.staff_licences
  for all to authenticated
  using (user_id = auth.uid() or is_workspace_member(user_id))
  with check (user_id = auth.uid() or is_workspace_member(user_id));

create policy "data_access" on public.staff_training
  for all to authenticated
  using (user_id = auth.uid() or is_workspace_member(user_id))
  with check (user_id = auth.uid() or is_workspace_member(user_id));

-- ── Staff portal tokens ─────────────────────────────────────
create policy "data_access" on public.staff_portal_tokens
  for all to authenticated
  using (user_id = auth.uid() or is_workspace_member(user_id))
  with check (user_id = auth.uid() or is_workspace_member(user_id));

-- Anon can read active tokens (needed to validate portal links)
create policy "anon_select" on public.staff_portal_tokens
  for select to anon using (true);

-- ── Staff invoice submissions ────────────────────────────────
create policy "data_access" on public.staff_invoice_submissions
  for all to authenticated
  using (user_id = auth.uid() or is_workspace_member(user_id))
  with check (user_id = auth.uid() or is_workspace_member(user_id));

-- Anon can submit invoices via staff portal
create policy "anon_insert" on public.staff_invoice_submissions
  for insert to anon with check (true);

-- Anon can view their own submission via active token
create policy "anon_select_by_token" on public.staff_invoice_submissions
  for select to anon
  using (token_id in (
    select id from public.staff_portal_tokens where active = true
  ));

-- Anon can recall (update status) their own recalled submission
create policy "anon_update_recalled" on public.staff_invoice_submissions
  for update to anon
  using (status = 'recalled') with check (true);

-- ── Staff applications ───────────────────────────────────────
-- Uses target_user_id instead of user_id
create policy "data_access" on public.staff_applications
  for all to authenticated
  using (target_user_id = auth.uid() or is_workspace_member(target_user_id))
  with check (target_user_id = auth.uid() or is_workspace_member(target_user_id));

-- Anon can submit applications via public /apply form
create policy "anon_insert" on public.staff_applications
  for insert to anon with check (true);

-- ── Workspace members ────────────────────────────────────────
-- Owner has full control over their workspace
create policy "owner_manage" on public.workspace_members
  for all to authenticated
  using (owner_user_id = auth.uid())
  with check (owner_user_id = auth.uid());

-- Members can read their own membership row (needed on login to resolve workspace)
create policy "member_read" on public.workspace_members
  for select to authenticated
  using (member_email = (auth.jwt() ->> 'email'));

-- Anon can check if an email is already a member (used on /signup)
create policy "anon_check" on public.workspace_members
  for select to anon using (true);




-- ============================================================
-- 5. ANON GRANTS
-- Required for public-facing forms: /apply and staff portal
-- ============================================================

grant usage on schema public to anon;
grant select          on public.staff_portal_tokens       to anon;
grant insert          on public.staff_invoice_submissions to anon;
grant select          on public.staff_invoice_submissions to anon;
grant update          on public.staff_invoice_submissions to anon;
grant insert          on public.staff_applications        to anon;
grant select          on public.workspace_members         to anon;

-- ============================================================
-- 6. REALTIME
-- Enables live updates for admin when drivers submit invoices
-- or applicants submit applications
-- ============================================================

alter publication supabase_realtime add table public.staff_invoice_submissions;
alter publication supabase_realtime add table public.staff_applications;

-- ============================================================
-- add new columns for PA rates in routes table
alter table public.routes add column if not exists pa_daily_rate numeric default 0;
alter table public.routes add column if not exists pa_pay_rate numeric default 0;

alter table public.routes 
add column if not exists rate_bands jsonb default '[]'::jsonb;

alter table public.allocations
  add column if not exists pa_staff_id text default null,
  add column if not exists pa_staff_name text default null,
  add column if not exists pa_days numeric default 0,
  add column if not exists pa_rate numeric default 0,
  add column if not exists pa_amount numeric default 0;

  alter table public.allocations
  add column if not exists additive_entries jsonb default '[]'::jsonb;

  alter table public.allocations
  add column if not exists has_rate_split boolean default false;

  -- Drop if partially created from failed previous run
drop table if exists public.billing_recipients cascade;

-- Recreate with owner field (matches other tables pattern)
create table if not exists public.billing_recipients (
  id                   uuid primary key default gen_random_uuid(),
  owner_user_id        uuid references auth.users(id) on delete cascade,
  name                 text not null,
  address              text default '',
  email                text default '',
  phone                text default '',
  supplier_ref         text default '',
  is_default           boolean default false,
  active               boolean default true,
  last_invoice_number  integer default 0,
  notes                text default '',
  created_at           bigint
);

alter table public.billing_recipients enable row level security;

create policy "workspace_access" on public.billing_recipients
for all using (
  owner_user_id = auth.uid()
  or exists (
    select 1 from public.workspace_members wm
    where wm.owner_user_id = billing_recipients.owner_user_id
    and wm.member_user_id = auth.uid()
  )
);

-- Tag routes with client (UI to assign comes in Phase 2)
alter table public.routes
  add column if not exists client_id uuid
  references public.billing_recipients(id)
  on delete set null;

-- Tag invoices with client
alter table public.invoices
  add column if not exists client_id uuid
  references public.billing_recipients(id)
  on delete set null;

  alter table public.billing_recipients
  add column if not exists short_name text default '';

  -- Drop existing foreign key constraints
alter table public.routes drop constraint if exists routes_client_id_fkey;
alter table public.invoices drop constraint if exists invoices_client_id_fkey;

-- Convert id types to text
alter table public.billing_recipients alter column id type text;
alter table public.routes alter column client_id type text;
alter table public.invoices alter column client_id type text;

-- Re-add foreign key constraints
alter table public.routes
  add constraint routes_client_id_fkey
  foreign key (client_id) references public.billing_recipients(id) on delete set null;

alter table public.invoices
  add constraint invoices_client_id_fkey
  foreign key (client_id) references public.billing_recipients(id) on delete set null;


  -- Postgres RPC function with SECURITY DEFINER — it bypasses RLS but only returns data when a valid active token matches the staff_id. Secure and clean.
  create or replace function public.get_staff_info_for_portal(
  p_staff_id text,
  p_token text
)
returns table(staff_type text, phone text, address text)
language sql
security definer
stable
as $$
  select s.type, s.phone, s.address
  from public.staff s
  inner join public.staff_portal_tokens t on t.staff_id = s.id
  where s.id = p_staff_id
  and t.token = p_token
  and t.active = true
  limit 1;
$$;

-- ============================================================
-- 7. EDGE FUNCTION — delete-user
-- Deploy via: supabase functions deploy delete-user
-- Save the code below as: supabase/functions/delete-user/index.ts
-- ============================================================

/*
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

serve(async (req) => {
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  };

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    const adminClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const token = authHeader.replace("Bearer ", "");
    const { data: { user: caller }, error: authError } = await adminClient.auth.getUser(token);

    if (authError || !caller) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    const { memberEmail } = await req.json();
    if (!memberEmail) {
      return new Response(JSON.stringify({ error: "memberEmail required" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    const { data: membership } = await adminClient
      .from("workspace_members")
      .select("id")
      .eq("owner_user_id", caller.id)
      .eq("member_email", memberEmail.toLowerCase())
      .maybeSingle();

    if (!membership) {
      return new Response(JSON.stringify({ error: "Forbidden — not the owner" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    const { data: { users }, error: listError } = await adminClient.auth.admin.listUsers({
      page: 1, perPage: 1000
    });
    if (listError) throw listError;

    const userToDelete = users.find(u => u.email?.toLowerCase() === memberEmail.toLowerCase());
    if (userToDelete) {
      const { error: deleteError } = await adminClient.auth.admin.deleteUser(userToDelete.id);
      if (deleteError) throw deleteError;
    }

    await adminClient
      .from("workspace_members")
      .delete()
      .eq("owner_user_id", caller.id)
      .eq("member_email", memberEmail.toLowerCase());

    return new Response(JSON.stringify({ success: true }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" }
    });

  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }
});
*/



-- ============================================================
-- 9. SUPABASE DASHBOARD — MANUAL STEPS (per client)
-- ============================================================
-- Authentication > Settings:
--   Site URL:      https://app.clientdomain.co.uk
--   Redirect URLs: https://app.clientdomain.co.uk/reset-password
--
-- (Optional) Storage > New bucket:
--   Name: documents  |  Public: ON
--   Note: Cloudinary handles file storage — bucket not required

-- ============================================================
-- 10. ENV VARIABLES — set in Vercel per client deployment
-- ============================================================
-- VITE_SUPABASE_URL     = https://xxxxx.supabase.co
-- VITE_SUPABASE_ANON_KEY = eyJ...
-- VITE_OWNER_USER_ID    = uuid-of-owner (set after first signup)

-- ============================================================
-- 11. NEW CLIENT ONBOARDING CHECKLIST
-- ============================================================
-- [ ] Create new Supabase project
-- [ ] Update licence record above (client name, key, domain, email)
-- [ ] Run this SQL file
-- [ ] Deploy delete-user Edge Function
-- [ ] Set Authentication > Site URL + Redirect URLs in Supabase
-- [ ] Set Cloudinary: enable PDF delivery, Unsigned preset, allowed formats
-- [ ] Update src/config.js: companyName, companyInitials, primaryColour, licenceKey
-- [ ] Deploy to Vercel with VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY
-- [ ] Client goes to /signup → creates their account
-- [ ] Copy their UUID from Supabase Auth dashboard
-- [ ] Set VITE_OWNER_USER_ID in Vercel → Redeploy
-- [ ] Client configures Cloudinary in Settings page
-- [ ] Done ✓

-- added mot_expiry column to staff_licences table for MOT compliance tracking
alter table staff_licences add column if not exists mot_expiry date;

-- ============================================================
-- 13. UPDATE 2026-11-26 — security, multi-user, deductions
-- Safe to run more than once. Also used as the catch-up script
-- for existing databases (Crown Cars, Sunrise demo, XYZ test).
-- From now on every database change is added here (or as a new
-- dated section below) in ALL THREE master files.
-- ============================================================

-- ── 1. Who-changed-it stamp on every main table ────────────────────────────
create or replace function public.stamp_row()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
  else
    new.created_by := old.created_by;
  end if;
  return new;
end $$;

do $$
declare
  t text;
  tables text[] := array[
    'routes','invoices','staff','payments','remittances','allocations',
    'po_history','audit_log','children','attendance','school_holidays',
    'settings','staff_licences','staff_training','staff_portal_tokens',
    'staff_invoice_submissions','staff_applications','billing_recipients'];
begin
  foreach t in array tables loop
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = t
        and ((column_name = 'updated_at' and data_type <> 'timestamp with time zone')
          or (column_name in ('created_by','updated_by') and data_type <> 'uuid'))
    ) then
      raise exception 'Stopped: % already has updated_at/created_by/updated_by of a different type. Nothing was changed.', t;
    end if;
  end loop;
  foreach t in array tables loop
    execute format('alter table public.%I add column if not exists updated_at timestamptz not null default now()', t);
    execute format('alter table public.%I add column if not exists created_by uuid default auth.uid()', t);
    execute format('alter table public.%I add column if not exists updated_by uuid', t);
    execute format('drop trigger if exists trg_stamp_row on public.%I', t);
    execute format('create trigger trg_stamp_row before insert or update on public.%I
                    for each row execute function public.stamp_row()', t);
  end loop;
end $$;

-- ── 2. Indexes for per-month loading ───────────────────────────────────────
create index if not exists attendance_user_month_idx  on public.attendance  (user_id, year, month);
create index if not exists allocations_user_month_idx on public.allocations (user_id, year, month);
create index if not exists invoices_user_month_idx    on public.invoices    (user_id, year, month);
create index if not exists payments_user_month_idx    on public.payments    (user_id, year, month);

-- ── 3. Team members: access by linked login, roles, guard ──────────────────
alter table public.workspace_members
  add column if not exists role text not null default 'admin'
  check (role in ('owner','admin','operations','accounts','viewer'));

create or replace function public.is_workspace_member(owner_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.workspace_members
    where owner_user_id = owner_id and member_user_id = auth.uid()
  );
$$;

create or replace function public.workspace_role(owner_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when owner_id = auth.uid() then 'owner'
    else (select role from public.workspace_members
          where owner_user_id = owner_id and member_user_id = auth.uid() limit 1)
  end;
$$;

create or replace function public.guard_workspace_member_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.owner_user_id is distinct from old.owner_user_id then
    raise exception 'Not allowed: workspace cannot be changed';
  end if;
  if auth.uid() is distinct from old.owner_user_id then
    if new.member_email is distinct from old.member_email
       or new.member_user_id is distinct from auth.uid()
       or new.role is distinct from old.role then
      raise exception 'Not allowed';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_workspace_member_update on public.workspace_members;
create trigger trg_guard_workspace_member_update
  before update on public.workspace_members
  for each row execute function public.guard_workspace_member_update();

create or replace function public.is_invited(p_email text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from workspace_members where member_email = lower(trim(p_email)));
$$;
grant execute on function public.is_invited(text) to anon, authenticated;

-- ── 4. Staff portal: database functions are the only way in ────────────────
create or replace function public.portal_get_token(p_token text)
returns table(id text, staff_id text, staff_name text)
language sql stable security definer set search_path = public as $$
  select t.id::text, t.staff_id::text, t.staff_name::text
  from staff_portal_tokens t
  where t.token = p_token and t.active = true
  limit 1;
$$;

create or replace function public.portal_get_submission(p_token text, p_month int, p_year int)
returns table(id text, status text, review_notes jsonb)
language sql stable security definer set search_path = public as $$
  select s.id::text, s.status::text,
         case when s.status = 'recalled' then s.review_notes end
  from staff_invoice_submissions s
  join staff_portal_tokens t on t.id = s.token_id
  where t.token = p_token and t.active = true
    and s.month::text = p_month::text and s.year::text = p_year::text
  limit 1;
$$;

create or replace function public.portal_submit_invoice(
  p_token text, p_month int, p_year int, p_payload jsonb)
returns text
language plpgsql security definer set search_path = public as $$
declare
  v_token    staff_portal_tokens%rowtype;
  v_existing staff_invoice_submissions%rowtype;
  v_now      bigint  := (extract(epoch from now()) * 1000)::bigint;
  v_amount   numeric := coalesce((p_payload->>'invoice_amount')::numeric, 0);
  v_rec      jsonb;
begin
  select * into v_token from staff_portal_tokens
   where token = p_token and active = true limit 1;
  if not found then raise exception 'invalid_link'; end if;

  if p_year not between 2020 and 2100 or p_month not between 0 and 12 then
    raise exception 'invalid_period';
  end if;
  if v_amount < 0 or v_amount > 100000 then
    raise exception 'invalid_amount';
  end if;

  select * into v_existing from staff_invoice_submissions
   where token_id = v_token.id
     and month::text = p_month::text and year::text = p_year::text
   limit 1;
  if found and v_existing.status <> 'recalled' then
    raise exception 'already_submitted';
  end if;

  v_rec := jsonb_build_object(
    'id',             coalesce(v_existing.id::text, gen_random_uuid()::text),
    'token_id',       v_token.id,
    'user_id',        v_token.user_id,
    'staff_id',       v_token.staff_id,
    'staff_name',     coalesce(nullif(p_payload->>'staff_name', ''), v_token.staff_name),
    'month',          p_month,
    'year',           p_year,
    'route_entries',  coalesce(p_payload->'route_entries', '[]'::jsonb),
    'cover_entries',  coalesce(p_payload->'cover_entries', '[]'::jsonb),
    'days_confirmed', p_payload->'days_confirmed',
    'invoice_amount', v_amount,
    'period_from',    p_payload->'period_from',
    'period_to',      p_payload->'period_to',
    'signature_name', p_payload->'signature_name',
    'signature_date', p_payload->'signature_date',
    'status',         'submitted',
    'submitted_at',   v_now,
    'created_at',     coalesce(to_jsonb(v_existing.created_at), to_jsonb(v_now))
  );

  if v_existing.id is null then
    insert into staff_invoice_submissions (
      id, token_id, user_id, staff_id, staff_name, month, year,
      route_entries, cover_entries, days_confirmed, invoice_amount,
      period_from, period_to, signature_name, signature_date,
      notes, status, submitted_at, approved_at, payment_id, created_at)
    select id, token_id, user_id, staff_id, staff_name, month, year,
      route_entries, cover_entries, days_confirmed, invoice_amount,
      period_from, period_to, signature_name, signature_date,
      notes, status, submitted_at, approved_at, payment_id, created_at
    from jsonb_populate_record(null::staff_invoice_submissions, v_rec);
  else
    update staff_invoice_submissions s set
      (staff_name, route_entries, cover_entries, days_confirmed, invoice_amount,
       period_from, period_to, signature_name, signature_date,
       status, submitted_at, approved_at, payment_id, notes) =
      (select r.staff_name, r.route_entries, r.cover_entries, r.days_confirmed,
              r.invoice_amount, r.period_from, r.period_to, r.signature_name,
              r.signature_date, r.status, r.submitted_at, r.approved_at,
              r.payment_id, r.notes
       from jsonb_populate_record(null::staff_invoice_submissions, v_rec) r)
    where s.id = v_existing.id;
  end if;

  return v_rec->>'id';
end $$;

grant execute on function public.portal_get_token(text) to anon, authenticated;
grant execute on function public.portal_get_submission(text, int, int) to anon, authenticated;
grant execute on function public.portal_submit_invoice(text, int, int, jsonb) to anon, authenticated;

-- ── 5. Close anonymous access ──────────────────────────────────────────────
drop policy if exists anon_insert             on public.staff_invoice_submissions;
drop policy if exists anon_select_by_token    on public.staff_invoice_submissions;
drop policy if exists anon_update_recalled    on public.staff_invoice_submissions;
drop policy if exists anon_read_active        on public.staff_portal_tokens;
drop policy if exists anon_select             on public.staff_portal_tokens;
drop policy if exists anon_check_member_email on public.workspace_members;
drop policy if exists anon_check              on public.workspace_members; -- name used in master setup files

-- Anon no longer reads/writes these tables directly (portal uses the functions above)
revoke select                 on public.staff_portal_tokens       from anon;
revoke insert, select, update on public.staff_invoice_submissions from anon;
revoke select                 on public.workspace_members         from anon;

do $$
begin
  if exists (select 1 from pg_policies where schemaname = 'public'
             and tablename = 'staff_applications' and policyname = 'anon_insert') then
    execute 'alter policy anon_insert on public.staff_applications
             with check (status = ''pending'' and admin_notes is null)';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public'
             and tablename = 'billing_recipients' and policyname = 'workspace_access') then
    execute 'alter policy workspace_access on public.billing_recipients to authenticated';
  end if;
end $$;

-- Duplicate policies (data_access already covers owner + members)
drop policy if exists owner_all     on public.staff_invoice_submissions;
drop policy if exists member_select on public.staff_invoice_submissions;
drop policy if exists member_update on public.staff_invoice_submissions;
drop policy if exists member_delete on public.staff_invoice_submissions;
drop policy if exists owner_all     on public.staff_licences;
drop policy if exists member_select on public.staff_licences;
drop policy if exists member_update on public.staff_licences;
drop policy if exists member_delete on public.staff_licences;
drop policy if exists owner_all     on public.staff_portal_tokens;
drop policy if exists member_select on public.staff_portal_tokens;
drop policy if exists member_update on public.staff_portal_tokens;
drop policy if exists member_delete on public.staff_portal_tokens;
drop policy if exists owner_all     on public.staff_training;
drop policy if exists member_select on public.staff_training;
drop policy if exists member_update on public.staff_training;
drop policy if exists member_delete on public.staff_training;
drop policy if exists owner_read    on public.staff_applications;
drop policy if exists owner_update  on public.staff_applications;
drop policy if exists owner_delete  on public.staff_applications;

-- ── 6. Deductions (staff charges) ──────────────────────────────────────────
create table if not exists public.staff_charges (
  id            text primary key default gen_random_uuid()::text,
  user_id       uuid not null,
  staff_id      text,
  staff_name    text not null,
  is_external   boolean not null default false,
  charge_date   date not null default current_date,
  category      text not null default 'other',
  description   text,
  amount        numeric(10,2) not null check (amount > 0),
  deduct_month  int not null check (deduct_month between 0 and 11),
  deduct_year   int not null check (deduct_year between 2020 and 2100),
  group_id      text,
  instalment_no int not null default 1,
  instalments   int not null default 1,
  status        text not null default 'outstanding'
                check (status in ('outstanding','deducted','waived')),
  payment_id    text,
  notes         text,
  created_at    bigint not null default (extract(epoch from now()) * 1000)::bigint,
  updated_at    timestamptz not null default now(),
  created_by    uuid default auth.uid(),
  updated_by    uuid
);
alter table public.staff_charges enable row level security;
drop policy if exists data_access on public.staff_charges;
create policy data_access on public.staff_charges
  for all to authenticated
  using ((user_id = auth.uid()) or is_workspace_member(user_id))
  with check ((user_id = auth.uid()) or is_workspace_member(user_id));
drop trigger if exists trg_stamp_row on public.staff_charges;
create trigger trg_stamp_row
  before insert or update on public.staff_charges
  for each row execute function public.stamp_row();
create index if not exists staff_charges_user_month_idx
  on public.staff_charges (user_id, deduct_year, deduct_month);

-- ── 7. Members can link their own login on first sign-in ───────────────────
-- (AuthContext sets member_user_id; the guard trigger above stops anything else)
drop policy if exists member_update_own on public.workspace_members;
create policy member_update_own on public.workspace_members
  for update to authenticated
  using (member_email = (auth.jwt() ->> 'email'))
  with check (member_email = (auth.jwt() ->> 'email'));

-- ── 8. Portal "Your details" — now also returns the name ───────────────────
drop function if exists public.get_staff_info_for_portal(text, text);
create function public.get_staff_info_for_portal(p_staff_id text, p_token text)
returns table(staff_type text, phone text, address text, name text)
language sql stable security definer set search_path = public as $$
  select s.type, s.phone, s.address, s.name
  from public.staff s
  inner join public.staff_portal_tokens t on t.staff_id = s.id
  where s.id = p_staff_id and t.token = p_token and t.active = true
  limit 1;
$$;
grant execute on function public.get_staff_info_for_portal(text, text) to anon, authenticated;

-- ── 9. MOT expiry (compliance) ─────────────────────────────────────────────
alter table public.staff_licences add column if not exists mot_expiry date;

-- ============================================================
-- 14. UPDATE 2026-11-26 — DEMO DATABASE ONLY: weekly reset
-- Resets the Sunrise Transport demo every Monday 02:00 (UTC).
-- Now also clears deductions (staff_charges).
-- ============================================================

CREATE OR REPLACE FUNCTION public.reset_demo_data()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public
AS $function$
declare
  demo_uid uuid := 'f31a4d03-f72c-4d6b-89ff-4027ee739459'::uuid;
begin

  -- Clear in FK-safe order
  delete from public.notes                     where user_id = demo_uid;
  delete from public.invoice_holds             where user_id = demo_uid;
  delete from public.staff_charges             where user_id = demo_uid;
  delete from public.audit_log                 where user_id = demo_uid;
  delete from public.staff_portal_tokens       where user_id = demo_uid;
  delete from public.staff_invoice_submissions where user_id = demo_uid;
  delete from public.staff_applications        where target_user_id = demo_uid;
  delete from public.staff_training            where user_id = demo_uid;
  delete from public.staff_licences            where user_id = demo_uid;
  delete from public.attendance                where user_id = demo_uid;
  delete from public.school_holidays           where user_id = demo_uid;
  delete from public.allocations               where user_id = demo_uid;
  delete from public.payments                  where user_id = demo_uid;
  delete from public.remittances               where user_id = demo_uid;
  delete from public.invoices                  where user_id = demo_uid;
  delete from public.routes                    where user_id = demo_uid;
  delete from public.billing_recipients        where owner_user_id = demo_uid;
  delete from public.staff                     where user_id = demo_uid;
  delete from public.settings                  where user_id = demo_uid;
  delete from public.month_closes              where user_id = demo_uid;
  delete from public.expenses                  where user_id = demo_uid;

  -- Settings
  insert into public.settings (id, user_id, data) values (
    demo_uid::text, demo_uid,
    '{"companyName":"Sunrise Transport Ltd","address":"14 Station Road\nHorsham\nWest Sussex\nRH12 1HT","phone":"01403 752891","email":"admin@sunrisetransport.co.uk","vatNumber":"GB 456 7890 12","vatRate":20,"accountName":"Sunrise Transport Ltd","accountNo":"76543210","sortCode":"40-47-84","supplierNumber":"","cloudinaryCloudName":"","cloudinaryUploadPreset":"","logoUrl":"","licensingAuthorities":["Crawley","Mid Sussex","Horsham","Worthing","Adur","Other"],"trainingTypes":[{"name":"Safeguarding","renewalYears":3},{"name":"Disability Awareness","renewalYears":3},{"name":"Challenging Behaviour","renewalYears":3},{"name":"First Aid","renewalYears":3},{"name":"Manual Handling","renewalYears":2}]}'::jsonb
  );

  -- Billing recipient
  insert into public.billing_recipients (id, owner_user_id, name, short_name, address, email, phone, supplier_ref, is_default, active, last_invoice_number, notes, created_at) values
  ('demo_br_001', demo_uid, 'West Sussex County Council', 'WSCC', 'County Hall' || chr(10) || 'West Street' || chr(10) || 'Chichester' || chr(10) || 'PO19 1RQ', 'WSCCaccountspayable@westsussex.gov.uk', '01243 642136', '204751', true, true, 2003, '', 1700000000000);

  -- Staff
  insert into public.staff (id, user_id, name, short_name, type, phone, email, date_of_birth, nationality, status, address, bank_name, account_no, sort_code, notes, documents, created_at) values
  ('demo_staff_001', demo_uid, 'James Holloway', 'James', 'driver', '07712 334 891', 'j.holloway@email.com', '1978-04-12', 'British', 'active', '23 Oak Avenue, Horsham, RH12 2BT', 'Lloyds Bank', '87654321', '30-65-01', 'Reliable, 8 years experience. First aid renewal overdue.', '[]', 1700000001000),
  ('demo_staff_002', demo_uid, 'Karen Patel', 'Karen', 'driver', '07823 445 992', 'k.patel@email.com', '1985-09-23', 'British', 'active', '8 Birchwood Close, Crawley, RH10 3NP', 'Barclays', '23456789', '20-18-03', 'SEN-trained driver. Insurance renewal due July.', '[]', 1700000002000),
  ('demo_staff_003', demo_uid, 'David Okafor', 'Dave', 'driver', '07634 556 113', 'd.okafor@email.com', '1990-02-15', 'British', 'active', '41 Maple Street, Crawley, RH11 7QR', 'NatWest', '34567890', '60-12-34', 'Part-time Mon/Wed/Fri. Covers Karen when needed.', '[]', 1700000003000),
  ('demo_staff_004', demo_uid, 'Michelle Carter', 'Michelle', 'pa', '07856 778 335', 'm.carter@email.com', '1988-11-05', 'British', 'active', '62 Pine Road, Crawley, RH10 6DS', 'HSBC', '56789012', '40-14-09', 'Qualified SEN PA. First aid certified Level 3.', '[]', 1700000004000);

  -- Routes
  insert into public.routes (id, user_id, number, name, po_number, school, primary_driver_id, primary_pa_id, daily_rate, driver_daily_rate, pa_daily_rate, pa_pay_rate, rate_bands, operational_days, active, suspended, contract_start, contract_end, documents, notes, client_id, created_at) values
  ('demo_route_001', demo_uid, '50540', 'Philpots School Run', 'WSP000004701', 'Hazelwick Academy', 'demo_staff_001', null, 140.26, 95.00, 0.00, 0.00, '[]', '[1,2,3,4,5]', true, false, '2025-09-01', '2026-07-18', '[]', '3 pupils. AM only.', 'demo_br_001', 1700000001000),
  ('demo_route_002', demo_uid, '50641', 'Broadfield Morning Run', 'WSP000004856', 'Broadfield Academy', 'demo_staff_002', 'demo_staff_004', 107.40, 72.00, 35.40, 28.00, '[]', '[1,2,3,4,5]', true, false, '2025-09-01', '2026-07-18', '[]', 'SEN route. 2 pupils. PA required.', 'demo_br_001', 1700000002000),
  ('demo_route_003', demo_uid, '50732', 'Oriel High AM', 'WSP000004923', 'Oriel High School', 'demo_staff_003', null, 134.20, 90.00, 0.00, 0.00, '[]', '[1,3,5]', true, false, '2025-09-01', '2026-07-18', '[]', 'Mon/Wed/Fri only.', 'demo_br_001', 1700000003000);

  -- Invoices
  insert into public.invoices (id, user_id, invoice_number, po_number, invoice_date, month, year, route_number, route_name, days_worked, unit_price, net_total, vat, total, status, paid_amount, remittance_id, file_name, is_revised, revised_by, revision_note, original_invoice_id, notes, client_id, created_at) values
  ('demo_inv_001', demo_uid, '2001', 'WSP000004701', '2026-05-01', 3, 2026, '50540', 'Philpots School Run', 22, 140.26, 3085.72, 617.14, 3702.86, 'paid', 3702.86, 'demo_rem_001', 'INV-2001-R50540-Apr2026.pdf', false, null, '', null, '', 'demo_br_001', 1746057600000),
  ('demo_inv_002', demo_uid, '2002', 'WSP000004856', '2026-05-01', 3, 2026, '50641', 'Broadfield Morning Run', 22, 142.80, 3141.60, 628.32, 3769.92, 'paid', 3769.92, 'demo_rem_001', 'INV-2002-R50641-Apr2026.pdf', false, null, '', null, '', 'demo_br_001', 1746057600000),
  ('demo_inv_003', demo_uid, '2003', 'WSP000004923', '2026-05-01', 3, 2026, '50732', 'Oriel High AM', 14, 134.20, 1878.80, 375.76, 2254.56, 'paid', 2254.56, 'demo_rem_001', 'INV-2003-R50732-Apr2026.pdf', false, null, '', null, 'Mon/Wed/Fri — 14 days', 'demo_br_001', 1746057600000),
  ('demo_inv_004', demo_uid, '2004', 'WSP000004701', '2026-06-01', 4, 2026, '50540', 'Philpots School Run', 19, 140.26, 2664.94, 532.99, 3197.93, 'unpaid', 0, null, 'INV-2004-R50540-May2026.pdf', false, null, '', null, '', 'demo_br_001', 1748736000000),
  ('demo_inv_005', demo_uid, '2005', 'WSP000004856', '2026-06-01', 4, 2026, '50641', 'Broadfield Morning Run', 19, 142.80, 2713.20, 542.64, 3255.84, 'unpaid', 0, null, 'INV-2005-R50641-May2026.pdf', false, null, '', null, '', 'demo_br_001', 1748736000000),
  ('demo_inv_006', demo_uid, '2006', 'WSP000004923', '2026-06-01', 4, 2026, '50732', 'Oriel High AM', 12, 134.20, 1610.40, 322.08, 1932.48, 'unpaid', 0, null, 'INV-2006-R50732-May2026.pdf', false, null, '', null, 'Mon/Wed/Fri — 12 days', 'demo_br_001', 1748736000000);

  -- Remittance
  insert into public.remittances (id, user_id, payment_number, total, payment_date, items, file_name, created_at) values
  ('demo_rem_001', demo_uid, '31491', 9727.34, '2026-05-15', '[{"invoiceNumber":"2001","amount":3702.86},{"invoiceNumber":"2002","amount":3769.92},{"invoiceNumber":"2003","amount":2254.56}]'::jsonb, 'WSCC-Remittance-31491-May2026.pdf', 1747267200000);

  -- Allocations
  insert into public.allocations (id, user_id, route_id, route_number, route_name, month, year, total_days, regular_staff_id, regular_days, regular_rate, regular_amount, temp_staff_id, temp_staff_name, temp_days, temp_rate, temp_amount, cover_entries, absence_reason, notes, pa_staff_id, pa_staff_name, pa_days, pa_rate, pa_amount, additive_entries, has_rate_split, created_at) values
  ('demo_alloc_001', demo_uid, 'demo_route_001', '50540', 'Philpots School Run', 3, 2026, 22, 'demo_staff_001', 22, 95.00, 2090.00, null, null, 0, 0.00, 0.00, '[]', '', '', null, null, 0, 0.00, 0.00, '[]', false, 1746057600000),
  ('demo_alloc_002', demo_uid, 'demo_route_002', '50641', 'Broadfield Morning Run', 3, 2026, 22, 'demo_staff_002', 20, 72.00, 1440.00, null, null, 0, 0.00, 0.00, '[{"staffId":"demo_staff_003","staffName":"David Okafor","days":2,"rate":72.00,"amount":144.00}]', 'Sick leave', 'Karen absent Tue 14 & Thu 16 Apr — David covered', 'demo_staff_004', 'Michelle Carter', 22, 28.00, 616.00, '[]', false, 1746057600000),
  ('demo_alloc_003', demo_uid, 'demo_route_003', '50732', 'Oriel High AM', 3, 2026, 14, 'demo_staff_003', 14, 90.00, 1260.00, null, null, 0, 0.00, 0.00, '[]', '', 'Mon/Wed/Fri only — 14 days in April', null, null, 0, 0.00, 0.00, '[]', false, 1746057600000);

  -- Payments
  insert into public.payments (id, user_id, staff_id, amount, date, type, month, year, reference, notes, allocation_ids, period_month, period_year, is_external, created_at) values
  ('demo_pay_001', demo_uid, 'demo_staff_001', 2090.00, '2026-05-25', 'bacs', 3, 2026, 'PAY-APR26-JAMES', 'April 2026 — Route 50540', '["demo_alloc_001"]', 3, 2026, false, 1748131200000),
  ('demo_pay_002', demo_uid, 'demo_staff_002', 1440.00, '2026-05-25', 'bacs', 3, 2026, 'PAY-APR26-KAREN', 'April 2026 — Route 50641', '["demo_alloc_002"]', 3, 2026, false, 1748131200000),
  ('demo_pay_003', demo_uid, 'demo_staff_004', 616.00, '2026-05-25', 'bacs', 3, 2026, 'PAY-APR26-MICHELLE', 'April 2026 — PA Route 50641', '["demo_alloc_002"]', 3, 2026, false, 1748131200000);

  -- Attendance
  insert into public.attendance (id, user_id, month, year, date, route_id, route_number, status, days_value, is_split_run, driver_id, driver_name, is_cover_driver, pa_id, pa_name, is_external_driver, is_external_pa, children_attendance, no_run_reason, notes, created_at) values
  ('demo_att_001', demo_uid, 3, 2026, '2026-04-14', 'demo_route_001', '50540', 'ran', 1, false, 'demo_staff_001', 'James Holloway', false, null, null, false, false, '[]', null, '', 1776124800000),
  ('demo_att_002', demo_uid, 3, 2026, '2026-04-14', 'demo_route_002', '50641', 'ran', 1, false, 'demo_staff_002', 'Karen Patel', false, 'demo_staff_004', 'Michelle Carter', false, false, '[]', null, '', 1776124800000),
  ('demo_att_003', demo_uid, 3, 2026, '2026-04-14', 'demo_route_003', '50732', 'ran', 1, false, 'demo_staff_003', 'David Okafor', false, null, null, false, false, '[]', null, '', 1776124800000),
  ('demo_att_004', demo_uid, 3, 2026, '2026-04-15', 'demo_route_001', '50540', 'ran', 1, false, 'demo_staff_001', 'James Holloway', false, null, null, false, false, '[]', null, '', 1776211200000),
  ('demo_att_005', demo_uid, 3, 2026, '2026-04-15', 'demo_route_002', '50641', 'ran', 1, false, 'demo_staff_003', 'David Okafor', true, 'demo_staff_004', 'Michelle Carter', false, false, '[]', null, 'Karen sick — David covering', 1776211200000),
  ('demo_att_006', demo_uid, 3, 2026, '2026-04-16', 'demo_route_001', '50540', 'ran', 1, false, 'demo_staff_001', 'James Holloway', false, null, null, false, false, '[]', null, '', 1776297600000),
  ('demo_att_007', demo_uid, 3, 2026, '2026-04-16', 'demo_route_002', '50641', 'ran', 1, false, 'demo_staff_002', 'Karen Patel', false, 'demo_staff_004', 'Michelle Carter', false, false, '[]', null, '', 1776297600000),
  ('demo_att_008', demo_uid, 3, 2026, '2026-04-16', 'demo_route_003', '50732', 'ran', 1, false, 'demo_staff_003', 'David Okafor', false, null, null, false, false, '[]', null, '', 1776297600000),
  ('demo_att_009', demo_uid, 3, 2026, '2026-04-17', 'demo_route_001', '50540', 'ran', 1, false, 'demo_staff_001', 'James Holloway', false, null, null, false, false, '[]', null, '', 1776384000000),
  ('demo_att_010', demo_uid, 3, 2026, '2026-04-17', 'demo_route_002', '50641', 'ran', 1, false, 'demo_staff_003', 'David Okafor', true, 'demo_staff_004', 'Michelle Carter', false, false, '[]', null, 'Karen sick — David covering', 1776384000000),
  ('demo_att_011', demo_uid, 3, 2026, '2026-04-18', 'demo_route_001', '50540', 'ran', 1, false, 'demo_staff_001', 'James Holloway', false, null, null, false, false, '[]', null, '', 1776470400000),
  ('demo_att_012', demo_uid, 3, 2026, '2026-04-18', 'demo_route_002', '50641', 'ran', 1, false, 'demo_staff_002', 'Karen Patel', false, 'demo_staff_004', 'Michelle Carter', false, false, '[]', null, '', 1776470400000),
  ('demo_att_013', demo_uid, 3, 2026, '2026-04-18', 'demo_route_003', '50732', 'ran', 1, false, 'demo_staff_003', 'David Okafor', false, null, null, false, false, '[]', null, '', 1776470400000);

  -- School holidays
  insert into public.school_holidays (id, user_id, date, label, type, all_routes, route_ids, month, year, created_at) values
  ('demo_hol_001', demo_uid, '2026-04-03', 'Good Friday',            'bank_holiday',   true, '[]', 3, 2026, 1700000001000),
  ('demo_hol_002', demo_uid, '2026-04-06', 'Easter Monday',          'bank_holiday',   true, '[]', 3, 2026, 1700000001000),
  ('demo_hol_003', demo_uid, '2026-04-07', 'Easter School Holiday',  'school_holiday', true, '[]', 3, 2026, 1700000001000),
  ('demo_hol_004', demo_uid, '2026-04-08', 'Easter School Holiday',  'school_holiday', true, '[]', 3, 2026, 1700000001000),
  ('demo_hol_005', demo_uid, '2026-05-04', 'Early May Bank Holiday', 'bank_holiday',   true, '[]', 4, 2026, 1700000001000);

  -- Staff licences
  insert into public.staff_licences (id, user_id, staff_id, authority, driver_licence_number, driver_licence_expiry, vehicle_make, vehicle_model, vehicle_colour, vehicle_registration, vehicle_licence_number, vehicle_licence_expiry, insurance_expiry, documents, notes, created_at) values
  ('demo_lic_001', demo_uid, 'demo_staff_001', 'Horsham',  'HOLLA781234JH9AB', '2029-04-12', 'Toyota',     'Proace',   'Silver', 'HT23 XYZ', 'HM-DRV-4421', '2026-06-30', '2027-01-01', '[]', 'Vehicle licence expires 30 Jun 2026.', 1700000001000),
  ('demo_lic_002', demo_uid, 'demo_staff_002', 'Crawley',  'PATEL851234KP5CD', '2030-09-23', 'Ford',       'Tourneo',  'White',  'CW22 ABC', 'CW-DRV-8832', '2027-07-20', '2026-07-05', '[]', 'Insurance due renewal Jul 2026.',      1700000002000),
  ('demo_lic_003', demo_uid, 'demo_staff_003', 'Crawley',  'OKFOR901234DO3EF', '2031-02-15', 'Volkswagen', 'Caravelle','Black',  'CW71 DEF', 'CW-DRV-9941', '2027-01-10', '2027-06-01', '[]', 'Part-time Mon/Wed/Fri.',               1700000003000);

  -- Staff training
  insert into public.staff_training (id, user_id, staff_id, training_type, renewal_years, completed_date, expiry_date, certificate_url, notes, created_at) values
  ('demo_trn_001', demo_uid, 'demo_staff_001', 'Safeguarding',         3, '2024-09-10', '2027-09-10', null, '',                       1700000001000),
  ('demo_trn_002', demo_uid, 'demo_staff_001', 'Disability Awareness', 3, '2024-09-10', '2027-09-10', null, '',                       1700000001000),
  ('demo_trn_003', demo_uid, 'demo_staff_001', 'First Aid',            3, '2023-05-01', '2026-05-01', null, 'EXPIRED — renewal overdue', 1700000001000),
  ('demo_trn_004', demo_uid, 'demo_staff_002', 'Safeguarding',         3, '2025-01-20', '2028-01-20', null, '',                       1700000002000),
  ('demo_trn_005', demo_uid, 'demo_staff_002', 'Disability Awareness', 3, '2025-01-20', '2028-01-20', null, '',                       1700000002000),
  ('demo_trn_006', demo_uid, 'demo_staff_002', 'Challenging Behaviour',3, '2025-01-20', '2028-01-20', null, '',                       1700000002000),
  ('demo_trn_007', demo_uid, 'demo_staff_003', 'Safeguarding',         3, '2024-11-05', '2027-11-05', null, '',                       1700000003000),
  ('demo_trn_008', demo_uid, 'demo_staff_003', 'First Aid',            3, '2024-11-05', '2027-11-05', null, '',                       1700000003000),
  ('demo_trn_009', demo_uid, 'demo_staff_004', 'Safeguarding',         3, '2025-03-14', '2028-03-14', null, '',                       1700000004000),
  ('demo_trn_010', demo_uid, 'demo_staff_004', 'Challenging Behaviour',3, '2025-03-14', '2028-03-14', null, '',                       1700000004000);

  -- Portal token
  insert into public.staff_portal_tokens (id, user_id, staff_id, staff_name, token, active, created_at) values
  ('demo_tok_001', demo_uid, 'demo_staff_001', 'James Holloway', 'DEMO-PORTAL-JAMES-2026', true, 1700000001000);

  -- Invoice submission
  insert into public.staff_invoice_submissions (id, user_id, token_id, staff_id, staff_name, month, year, route_entries, cover_entries, days_confirmed, invoice_number, invoice_amount, period_from, period_to, signature_name, signature_date, notes, status, submitted_at, approved_at, payment_id, created_at) values
  ('demo_sub_001', demo_uid, 'demo_tok_001', 'demo_staff_001', 'James Holloway', 3, 2026,
   '[{"routeName":"50540 Philpots School Run","days":[{"date":"2026-04-01","amount":95},{"date":"2026-04-02","amount":95},{"date":"2026-04-09","amount":95},{"date":"2026-04-10","amount":95},{"date":"2026-04-13","amount":95},{"date":"2026-04-14","amount":95},{"date":"2026-04-15","amount":95},{"date":"2026-04-16","amount":95},{"date":"2026-04-17","amount":95},{"date":"2026-04-20","amount":95},{"date":"2026-04-21","amount":95},{"date":"2026-04-22","amount":95},{"date":"2026-04-23","amount":95},{"date":"2026-04-24","amount":95},{"date":"2026-04-27","amount":95},{"date":"2026-04-28","amount":95},{"date":"2026-04-29","amount":95},{"date":"2026-04-30","amount":95},{"date":"2026-05-05","amount":95},{"date":"2026-05-06","amount":95},{"date":"2026-05-07","amount":95},{"date":"2026-05-08","amount":95}],"weekendDays":[],"total":2090}]'::jsonb,
   '[]'::jsonb, 22, null, 2090.00, '2026-04-01', '2026-04-30', 'James Holloway', '2026-05-01', null, 'submitted', 1746144000000, null, null, 1746144000000);

  -- Application
  insert into public.staff_applications (id, target_user_id, position_type, full_name, email, phone, current_address, nationality, has_uk_driving_licence, requires_work_permit, has_convictions, dbs_registered, dbs_name, dbs_dob, dbs_cert_number, dbs_update_id, applicant_refs, declaration_agreed, declaration_name, declaration_date, status, admin_notes, created_at) values
  ('demo_app_001', demo_uid, 'driver', 'Tom Bradley', 'tbradley.driver@email.com', '07834 567 890', '15 Beech Way, Crawley, RH11 8QT', 'British', true, false, false, true, 'Tom Bradley', '1991-07-22', 'DBS-2024-00123456', 'UPD-00987654', '[{"name":"Mike Johnson","phone":"07712 000111","relationship":"Previous employer","address":"Brighton Transport Ltd, BN1 2AB"},{"name":"Sarah Chen","phone":"07823 000222","relationship":"Character reference","address":"12 Oak Street, Horsham, RH12 3AB"}]'::jsonb, true, 'Tom Bradley', '2026-05-15', 'pending', null, 1747267200000);

end;
$function$;

create extension if not exists pg_cron;
do $$
begin
  perform cron.unschedule(jobname) from cron.job
   where jobname in ('demo-reset-every-2-days', 'demo-weekly-reset');
end $$;
select cron.schedule('demo-weekly-reset', '0 2 * * 1', 'select public.reset_demo_data()');

-- ============================================================
-- 15. UPDATE 2026-11-29 — invoice holds (route months that can't be
-- invoiced yet: no PO, PO expired, rate change, WSCC query…)
-- Safe to run more than once. Add to ALL THREE master files and run on
-- every live database (Crown Cars, Sunrise demo, XYZ test).
-- (Section 14 is the demo-only weekly reset; client/v3 skip from 13 to 15.)
-- ============================================================

create table if not exists public.invoice_holds (
  id            text primary key default gen_random_uuid()::text,
  user_id       uuid not null,
  route_id      text not null,
  route_number  text,
  route_name    text,
  month         int  not null check (month between 0 and 11),
  year          int  not null check (year between 2020 and 2100),
  reason        text not null default 'no_po'
                check (reason in ('no_po','po_expired','rate_change','wscc_query','other')),
  note          text,
  expected_date date,
  chaser        text,             -- who is chasing (team member)
  status        text not null default 'on_hold'
                check (status in ('on_hold','released')),
  released_at   bigint,
  invoice_id    text,             -- invoice raised once released
  created_at    bigint not null default (extract(epoch from now()) * 1000)::bigint,
  updated_at    timestamptz not null default now(),
  created_by    uuid default auth.uid(),
  updated_by    uuid
);

-- One hold record per route per month
create unique index if not exists invoice_holds_route_month_uidx
  on public.invoice_holds (user_id, route_id, year, month);
create index if not exists invoice_holds_user_status_idx
  on public.invoice_holds (user_id, status);

alter table public.invoice_holds enable row level security;
drop policy if exists data_access on public.invoice_holds;
create policy data_access on public.invoice_holds
  for all to authenticated
  using ((user_id = auth.uid()) or is_workspace_member(user_id))
  with check ((user_id = auth.uid()) or is_workspace_member(user_id));

drop trigger if exists trg_stamp_row on public.invoice_holds;
create trigger trg_stamp_row
  before insert or update on public.invoice_holds
  for each row execute function public.stamp_row();


-- ============================================================
-- 16. UPDATE 2026-11-29 — rate saved with each invoice hold
-- The contract (and PA) day rate at the time a month was put on hold,
-- so held months can be invoiced at the old rate once the PO arrives.
-- Empty = use the route's current rate. Safe to run more than once.
-- Add to ALL THREE master files and run on every live database.
-- ============================================================

alter table public.invoice_holds
  add column if not exists day_rate    numeric(10,2),
  add column if not exists pa_day_rate numeric(10,2);


-- ============================================================
-- 17. UPDATE 2026-11-29 — notes (problems 5 and 6)
-- Time-sensitive notes linked to routes, staff, invoices, payments or
-- submissions. Scope: one month, pinned (every month until resolved or
-- an end month), or general. Safe to run more than once.
-- Add to ALL THREE master files and run on every live database.
-- ============================================================

create table if not exists public.notes (
  id              text primary key default gen_random_uuid()::text,
  user_id         uuid not null,
  body            text not null,
  -- [{ "type": "route"|"staff"|"invoice"|"payment"|"submission",
  --    "id": "...", "label": "Route 1234" }]  label kept if the item goes
  links           jsonb not null default '[]'::jsonb,
  scope           text not null default 'month'
                  check (scope in ('month','pinned','general')),
  month           int  check (month between 0 and 11),        -- month, or pinned start
  year            int  check (year between 2020 and 2100),
  end_month       int  check (end_month between 0 and 11),    -- pinned only, optional
  end_year        int  check (end_year between 2020 and 2100),
  category        text not null default 'other'
                  check (category in ('invoicing','payments','route','staff','compliance','other')),
  priority        text not null default 'normal'
                  check (priority in ('normal','important')),
  status          text not null default 'open'
                  check (status in ('open','resolved')),
  resolved_at     bigint,
  resolved_by     text,
  remind_on       date,
  read_months     jsonb not null default '[]'::jsonb,  -- months ticked as read on Month Close (year*12+month)
  attachment_path text,                                -- comes with P1-10
  attachment_name text,
  created_at      bigint not null default (extract(epoch from now()) * 1000)::bigint,
  updated_at      timestamptz not null default now(),
  created_by      uuid default auth.uid(),
  updated_by      uuid,
  constraint notes_month_needed
    check (scope = 'general' or (month is not null and year is not null))
);

create index if not exists notes_user_status_idx on public.notes (user_id, status);
create index if not exists notes_user_period_idx on public.notes (user_id, year, month);

alter table public.notes enable row level security;
drop policy if exists data_access on public.notes;
create policy data_access on public.notes
  for all to authenticated
  using ((user_id = auth.uid()) or is_workspace_member(user_id))
  with check ((user_id = auth.uid()) or is_workspace_member(user_id));

drop trigger if exists trg_stamp_row on public.notes;
create trigger trg_stamp_row
  before insert or update on public.notes
  for each row execute function public.stamp_row();


-- ============================================================
-- 18. UPDATE 2026-11-30 — save whether an invoice is a credit note
-- The app marked credit notes but the mark was never stored, so after a
-- reload they looked like normal invoices. Adds the column and marks the
-- existing ones (CN- numbers or a negative total). Safe to run again.
-- Add to ALL THREE master files and run on every live database.
-- ============================================================

alter table public.invoices
  add column if not exists type text not null default 'invoice';

alter table public.invoices drop constraint if exists invoices_type_check;
alter table public.invoices
  add constraint invoices_type_check check (type in ('invoice','credit_note'));

update public.invoices
   set type = 'credit_note'
 where type = 'invoice'
   and (invoice_number ilike 'CN-%' or total < 0);


-- ============================================================
-- 19. UPDATE 2026-11-30 — month close (P1-01 to P1-04)
-- One row per closed month: who closed it and when, the reason if
-- anything was still outstanding, what was outstanding, and a summary of
-- the month's figures at that moment. Reopening keeps the row (status
-- 'reopened') so the history stays. Safe to run more than once.
-- Add to ALL THREE master files and run on every live database.
-- ============================================================

create table if not exists public.month_closes (
  id             text primary key default gen_random_uuid()::text,
  user_id        uuid not null,
  month          int  not null check (month between 0 and 11),
  year           int  not null check (year between 2020 and 2100),
  status         text not null default 'closed'
                 check (status in ('closed','reopened')),
  closed_at      bigint,
  closed_by      text,
  reason         text,                               -- when closed with items outstanding
  outstanding    jsonb not null default '[]'::jsonb, -- what was still open at close
  summary        jsonb not null default '{}'::jsonb, -- the month's figures at close
  reopened_at    bigint,
  reopened_by    text,
  reopen_reason  text,
  created_at     bigint not null default (extract(epoch from now()) * 1000)::bigint,
  updated_at     timestamptz not null default now(),
  created_by     uuid default auth.uid(),
  updated_by     uuid
);

create unique index if not exists month_closes_user_period_uidx
  on public.month_closes (user_id, year, month);

alter table public.month_closes enable row level security;
drop policy if exists data_access on public.month_closes;
create policy data_access on public.month_closes
  for all to authenticated
  using ((user_id = auth.uid()) or is_workspace_member(user_id))
  with check ((user_id = auth.uid()) or is_workspace_member(user_id));

drop trigger if exists trg_stamp_row on public.month_closes;
create trigger trg_stamp_row
  before insert or update on public.month_closes
  for each row execute function public.stamp_row();


-- ============================================================
-- 20. UPDATE 2026-12-01 — expenses (Phase 2, P2-06)
-- Business costs with VAT. Amounts in pounds. date = the receipt date;
-- paid_date = when it was paid (cash-accounting VAT counts then).
-- paid_from 'director' = paid personally, owed back to the director
-- (director's loan account). Receipt file comes with P2-07.
-- Add to ALL THREE master files and run on every live database.
-- ============================================================

create table if not exists public.expenses (
  id               text primary key default gen_random_uuid()::text,
  user_id          uuid not null,
  date             date not null,
  paid_date        date,
  supplier         text not null default '',
  category         text not null default 'Other',
  description      text not null default '',
  net              numeric(12,2) not null default 0,
  vat              numeric(12,2) not null default 0,
  gross            numeric(12,2) not null default 0,
  vat_rate         numeric(5,2),                    -- 20, 5, 0 or null when typed by hand
  has_vat_receipt  boolean not null default false,
  paid_from        text not null default 'company_bank'
                   check (paid_from in ('company_bank','company_card','director','cash')),
  receipt_path     text,
  receipt_name     text,
  notes            text not null default '',
  created_at       bigint not null default (extract(epoch from now()) * 1000)::bigint,
  updated_at       timestamptz not null default now(),
  created_by       uuid default auth.uid(),
  updated_by       uuid,
  constraint expenses_amounts_add_up check (abs(net + vat - gross) < 0.02)
);

create index if not exists expenses_user_date_idx on public.expenses (user_id, date);

alter table public.expenses enable row level security;
drop policy if exists data_access on public.expenses;
create policy data_access on public.expenses
  for all to authenticated
  using ((user_id = auth.uid()) or is_workspace_member(user_id))
  with check ((user_id = auth.uid()) or is_workspace_member(user_id));

drop trigger if exists trg_stamp_row on public.expenses;
create trigger trg_stamp_row
  before insert or update on public.expenses
  for each row execute function public.stamp_row();

  -- ============================================================
-- 22. UPDATE 2026-12-05 — VAT returns (Phase 2, P2-02 to P2-05)
-- One row per VAT period, made when it is first needed (an adjustment,
-- pack sent, filed or paid). period_key = "YYYY-MM" of the period's last
-- month, e.g. '2026-11' for Sep–Nov 2026.
--   adjustments      [{id, box, amount, note, date}] extra lines on the return
--   interim_payments [{id, date, amount, paidAt}] annual accounting scheme
--   frozen           the app's figures and lines when marked as filed, so
--                    later changes carry into the next return as corrections
--   filed_figures    {1..9} the boxes the accountant actually submitted
-- Also: expenses.is_capital_asset (flat rate scheme: VAT on a single asset
-- of £2,000 or more can still be claimed).
-- Add to ALL THREE master files and run on every live database.
-- ============================================================

create table if not exists public.vat_returns (
  id               text primary key default gen_random_uuid()::text,
  user_id          uuid not null,
  period_key       text not null,
  period_start     date,
  period_end       date,
  status           text not null default 'open'
                   check (status in ('open','pack_sent','filed','paid')),
  adjustments      jsonb not null default '[]',
  interim_payments jsonb not null default '[]',
  notes            text not null default '',
  pack_sent_at     timestamptz,
  frozen           jsonb,
  filed_figures    jsonb,
  filed_at         date,
  filed_by         uuid,
  hmrc_reference   text,
  paid_at          date,
  paid_amount      numeric(12,2),
  created_at       bigint not null default (extract(epoch from now()) * 1000)::bigint,
  updated_at       timestamptz not null default now(),
  created_by       uuid default auth.uid(),
  updated_by       uuid,
  constraint vat_returns_one_per_period unique (user_id, period_key)
);

alter table public.vat_returns enable row level security;
drop policy if exists data_access on public.vat_returns;
create policy data_access on public.vat_returns
  for all to authenticated
  using ((user_id = auth.uid()) or is_workspace_member(user_id))
  with check ((user_id = auth.uid()) or is_workspace_member(user_id));

drop trigger if exists trg_stamp_row on public.vat_returns;
create trigger trg_stamp_row
  before insert or update on public.vat_returns
  for each row execute function public.stamp_row();

alter table public.expenses
  add column if not exists is_capital_asset boolean not null default false;

-- Check: should list the new table's columns and the new expenses column
select table_name, column_name from information_schema.columns
 where table_schema = 'public'
   and (table_name = 'vat_returns' or column_name = 'is_capital_asset')
 order by table_name, ordinal_position;

 -- ============================================================
-- 23. UPDATE 2026-12-05 — Office records for cover / external (P1-10)
-- office_details: {lines:[{routeLabel, role, days, amount}],
--   attachments:[{name, url, publicId, uploadedAt}], recordedBy, recordedAt}
-- Only set on status 'office_recorded'. Add to ALL THREE master files and
-- run on every live database.
-- ============================================================
alter table public.staff_invoice_submissions
  add column if not exists office_details jsonb;

-- Check: should return one row
select column_name, data_type from information_schema.columns
 where table_schema = 'public'
   and table_name = 'staff_invoice_submissions'
   and column_name = 'office_details';


-- ============================================================
-- 24. UPDATE 2026-12-08 — Payroll register and HMRC payments (P2-14, P2-15)
-- payroll_runs: one row per employee per pay month, figures copied from
--   the payslip / payroll report. Amounts in pounds.
--   net pay = gross - tax - employee NI - employee pension - other deductions
--   owed to HMRC = tax + employee NI + employer NI
--   cost to the company = gross + employer NI + employer pension
-- hmrc_payments: each payment made to HMRC.
--   kind 'vat' → period_key 'YYYY-MM' (the VAT period's last month)
--   kind 'paye' → period_key 'YYYY-MM-05' (the PAYE period's last day)
--   kind 'ct' → period_key 'YYYY-MM-DD' (the financial year end)
--   kind 'penalty' / 'other' → period_key optional
-- Add to ALL THREE master files and run on every live database.
-- ============================================================

create table if not exists public.payroll_runs (
  id                 text primary key default gen_random_uuid()::text,
  user_id            uuid not null,
  employee_name      text not null default 'Director',
  month              int  not null check (month between 0 and 11),
  year               int  not null,
  pay_date           date,
  gross              numeric(12,2) not null default 0,
  tax                numeric(12,2) not null default 0,
  employee_ni        numeric(12,2) not null default 0,
  employer_ni        numeric(12,2) not null default 0,
  employee_pension   numeric(12,2) not null default 0,
  employer_pension   numeric(12,2) not null default 0,
  other_deductions   numeric(12,2) not null default 0,
  notes              text not null default '',
  created_at         bigint not null default (extract(epoch from now()) * 1000)::bigint,
  updated_at         timestamptz not null default now(),
  created_by         uuid default auth.uid(),
  updated_by         uuid,
  constraint payroll_runs_one_per_month unique (user_id, employee_name, year, month)
);

alter table public.payroll_runs enable row level security;
drop policy if exists data_access on public.payroll_runs;
create policy data_access on public.payroll_runs
  for all to authenticated
  using ((user_id = auth.uid()) or is_workspace_member(user_id))
  with check ((user_id = auth.uid()) or is_workspace_member(user_id));

drop trigger if exists trg_stamp_row on public.payroll_runs;
create trigger trg_stamp_row
  before insert or update on public.payroll_runs
  for each row execute function public.stamp_row();

create table if not exists public.hmrc_payments (
  id           text primary key default gen_random_uuid()::text,
  user_id      uuid not null,
  paid_date    date not null,
  kind         text not null default 'other'
               check (kind in ('vat','paye','ct','penalty','other')),
  period_key   text not null default '',
  amount       numeric(12,2) not null default 0,
  reference    text not null default '',
  notes        text not null default '',
  created_at   bigint not null default (extract(epoch from now()) * 1000)::bigint,
  updated_at   timestamptz not null default now(),
  created_by   uuid default auth.uid(),
  updated_by   uuid
);

create index if not exists hmrc_payments_user_date_idx
  on public.hmrc_payments (user_id, paid_date);

alter table public.hmrc_payments enable row level security;
drop policy if exists data_access on public.hmrc_payments;
create policy data_access on public.hmrc_payments
  for all to authenticated
  using ((user_id = auth.uid()) or is_workspace_member(user_id))
  with check ((user_id = auth.uid()) or is_workspace_member(user_id));

drop trigger if exists trg_stamp_row on public.hmrc_payments;
create trigger trg_stamp_row
  before insert or update on public.hmrc_payments
  for each row execute function public.stamp_row();

-- Check: should list both new tables' columns
select table_name, column_name from information_schema.columns
 where table_schema = 'public'
   and table_name in ('payroll_runs', 'hmrc_payments')
 order by table_name, ordinal_position;


-- ============================================================
-- 25. UPDATE 2026-12-09 — Home office bills and mileage log (P2-10 to P2-13)
-- Records for the accountant, not company costs: the accountant decides
-- what can be claimed, and only their yearly figures become expenses
-- (kept in settings.homeMileage). Bill photos use the private receipt
-- storage, like expenses.
-- household_bills: one row per household bill (electricity, gas, …)
-- mileage_trips:   one row per journey in the director's own vehicle
-- Add to ALL THREE master files and run on every live database.
-- ============================================================

create table if not exists public.household_bills (
  id            text primary key default gen_random_uuid()::text,
  user_id       uuid not null,
  bill_date     date not null,
  bill_type     text not null default 'Other',
  supplier      text not null default '',
  amount        numeric(12,2) not null default 0,
  period_from   date,
  period_to     date,
  receipt_path  text not null default '',
  receipt_name  text not null default '',
  notes         text not null default '',
  created_at    bigint not null default (extract(epoch from now()) * 1000)::bigint,
  updated_at    timestamptz not null default now(),
  created_by    uuid default auth.uid(),
  updated_by    uuid
);

create index if not exists household_bills_user_date_idx
  on public.household_bills (user_id, bill_date);

alter table public.household_bills enable row level security;
drop policy if exists data_access on public.household_bills;
create policy data_access on public.household_bills
  for all to authenticated
  using ((user_id = auth.uid()) or is_workspace_member(user_id))
  with check ((user_id = auth.uid()) or is_workspace_member(user_id));

drop trigger if exists trg_stamp_row on public.household_bills;
create trigger trg_stamp_row
  before insert or update on public.household_bills
  for each row execute function public.stamp_row();

create table if not exists public.mileage_trips (
  id           text primary key default gen_random_uuid()::text,
  user_id      uuid not null,
  trip_date    date not null,
  from_place   text not null default '',
  to_place     text not null default '',
  purpose      text not null default '',
  miles        numeric(8,1) not null default 0,
  return_trip  boolean not null default false,
  vehicle      text not null default 'car'
               check (vehicle in ('car','motorcycle','bicycle')),
  unsure       boolean not null default false,
  notes        text not null default '',
  created_at   bigint not null default (extract(epoch from now()) * 1000)::bigint,
  updated_at   timestamptz not null default now(),
  created_by   uuid default auth.uid(),
  updated_by   uuid
);

create index if not exists mileage_trips_user_date_idx
  on public.mileage_trips (user_id, trip_date);

alter table public.mileage_trips enable row level security;
drop policy if exists data_access on public.mileage_trips;
create policy data_access on public.mileage_trips
  for all to authenticated
  using ((user_id = auth.uid()) or is_workspace_member(user_id))
  with check ((user_id = auth.uid()) or is_workspace_member(user_id));

drop trigger if exists trg_stamp_row on public.mileage_trips;
create trigger trg_stamp_row
  before insert or update on public.mileage_trips
  for each row execute function public.stamp_row();

-- Check: should list both new tables' columns
select table_name, column_name from information_schema.columns
 where table_schema = 'public'
   and table_name in ('household_bills', 'mileage_trips')
 order by table_name, ordinal_position;


-- ============================================================
 -- 26. UPDATE 2026-12-10 — Route operator licence and booked-on date
-- (for the licensing booking records report)

alter table public.routes add column if not exists booked_on date;

-- Check: should list both new columns
select column_name, data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'routes'
   and column_name in ('operator_licence', 'booked_on');

      ---============================================================
   --added route number column in po_history table
   -- Bring po_history in line with the master schema (safe to re-run)
alter table public.po_history add column if not exists route_id     text;
alter table public.po_history add column if not exists route_number text;
alter table public.po_history add column if not exists po_number    text;
alter table public.po_history add column if not exists start_date   text;
alter table public.po_history add column if not exists end_date     text;
alter table public.po_history add column if not exists notes        text;
alter table public.po_history add column if not exists created_at   bigint;

-- Make the API see the new column straight away
notify pgrst, 'reload schema';

-- Check: should list all 9 columns
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'po_history'
 order by ordinal_position;

      ---============================================================
 -- 27. UPDATE 2026-12-13 — Different AM/PM staff on a route, and pay
-- recorded on the day for covers and external staff
alter table public.routes add column if not exists split_staff    boolean default false;
alter table public.routes add column if not exists pm_driver_id   text;
alter table public.routes add column if not exists pm_pa_id       text;
alter table public.routes add column if not exists am_driver_rate numeric;
alter table public.routes add column if not exists pm_driver_rate numeric;
alter table public.routes add column if not exists am_pa_rate     numeric;
alter table public.routes add column if not exists pm_pa_rate     numeric;
alter table public.attendance add column if not exists pay_rates  jsonb;

notify pgrst, 'reload schema';

-- Check: should list all 8
select table_name, column_name from information_schema.columns
 where table_schema = 'public'
   and ((table_name = 'routes' and column_name in ('split_staff','pm_driver_id','pm_pa_id','am_driver_rate','pm_driver_rate','am_pa_rate','pm_pa_rate'))
     or (table_name = 'attendance' and column_name = 'pay_rates'));

            ---============================================================
     -- 28. UPDATE 2026-12-16 — Invoice lines (driver, PA, price change…)
alter table public.invoices add column if not exists lines jsonb;
notify pgrst, 'reload schema';

   ---============================================================
-- 29. UPDATE 2026-12-16 — Claim check: disputed days sent back to staff
alter table public.staff_invoice_submissions
  add column if not exists review_notes jsonb;

-- The portal also returns the disputed days, but only while the claim is
-- sent back (recalled). Its result columns change, so drop and recreate.
drop function if exists public.portal_get_submission(text, int, int);
create function public.portal_get_submission(p_token text, p_month int, p_year int)
returns table(id text, status text, review_notes jsonb)
language sql stable security definer set search_path = public as $$
  select s.id::text, s.status::text,
         case when s.status = 'recalled' then s.review_notes end
  from staff_invoice_submissions s
  join staff_portal_tokens t on t.id = s.token_id
  where t.token = p_token and t.active = true
    and s.month::text = p_month::text and s.year::text = p_year::text
  limit 1;
$$;
grant execute on function public.portal_get_submission(text, int, int) to anon, authenticated;

notify pgrst, 'reload schema';

-- Check: the portal still works for a staff link (returns 0 or 1 row)
select * from public.portal_get_submission('not-a-real-token', 8, 2026);

-- 29b. UPDATE 2026-12-16 — Sent-back claims: return the staff member's own
-- previous entries so the portal can pre-fill them (only while recalled)
drop function if exists public.portal_get_submission(text, int, int);
create function public.portal_get_submission(p_token text, p_month int, p_year int)
returns table(
  id text, status text, review_notes jsonb,
  route_entries jsonb, cover_entries jsonb, period_from text, period_to text
)
language sql stable security definer set search_path = public as $$
  select s.id::text, s.status::text,
         case when s.status = 'recalled' then s.review_notes end,
         case when s.status = 'recalled' then s.route_entries end,
         case when s.status = 'recalled' then s.cover_entries end,
         case when s.status = 'recalled' then s.period_from end,
         case when s.status = 'recalled' then s.period_to end
  from staff_invoice_submissions s
  join staff_portal_tokens t on t.id = s.token_id
  where t.token = p_token and t.active = true
    and s.month::text = p_month::text and s.year::text = p_year::text
  limit 1;
$$;
grant execute on function public.portal_get_submission(text, int, int) to anon, authenticated;

notify pgrst, 'reload schema';



-- ============================================================
-- 30. UPDATE 2026-12-17 — Office-recorded claims have no portal link
-- "Received another way" (status 'office_recorded') saves token_id null.
-- Older databases have token_id NOT NULL, so that save failed (23502).
-- Run on every live database (safe to run again).
-- ============================================================
alter table public.staff_invoice_submissions
  alter column token_id drop not null;
-- External / one-off cover people aren't in Staff, so staff_id is empty too
alter table public.staff_invoice_submissions
  alter column staff_id drop not null;

notify pgrst, 'reload schema';

-- Check: columns that still refuse empty values. Fine to see id,
-- updated_at (has a default) and, on older databases, user_id, staff_name,
-- month, year — the app always fills those. Not token_id or staff_id.
select column_name from information_schema.columns
 where table_schema = 'public'
   and table_name = 'staff_invoice_submissions'
   and is_nullable = 'NO';

   -- ============================================================
-- 31. UPDATE 2026-12-17 — Same required columns on every database
-- Crown Cars requires these columns; the master didn't. This makes every
-- database the same. (The licences table — SaaS customer licences — is in
-- Crown Cars only and is not touched.) The app always fills
-- them. A column that already has empty values is skipped and listed —
-- fix those rows, then run this again. Safe to run again.
-- ============================================================

   do $$
declare
  c record;
  n bigint;
begin
  for c in
    select * from (values
      ('staff_invoice_submissions', 'user_id'),
      ('staff_invoice_submissions', 'staff_name'),
      ('staff_invoice_submissions', 'month'),
      ('staff_invoice_submissions', 'year'),
      ('staff_portal_tokens',       'user_id'),
      ('staff_portal_tokens',       'staff_id'),
      ('staff_portal_tokens',       'staff_name'),
      ('staff_portal_tokens',       'token'),
      ('staff_licences',            'user_id'),
      ('staff_licences',            'staff_id'),
      ('staff_licences',            'authority'),
      ('staff_training',            'user_id'),
      ('staff_training',            'staff_id'),
      ('staff_training',            'training_type'),
      ('staff_training',            'completed_date'),
      ('staff_training',            'expiry_date'),
      ('staff_applications',        'target_user_id'),
      ('staff_applications',        'full_name'),
      ('staff_applications',        'position_type'),
      ('workspace_members',         'member_user_id')
    ) as v(t, col)
  loop
    execute format('select count(*) from public.%I where %I is null', c.t, c.col)
      into n;
    if n > 0 then
      raise notice 'SKIPPED %.% — % row(s) are empty', c.t, c.col, n;
    else
      execute format('alter table public.%I alter column %I set not null',
                     c.t, c.col);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';






-- Check: run the required-columns list on each database and compare.
-- They should now match (Crown Cars may also list its own licences table).
select table_name, column_name
from information_schema.columns
where table_schema = 'public'
  and is_nullable = 'NO'
  and column_default is null
  and column_name not in ('id')
order by table_name, column_name;

-- ============================================================
-- 32. UPDATE 2026-12-20 — Route first and last run days
-- "Booked on" becomes "First run day". Attendance only allows days between
-- the first and last run day (either can be empty = no limit).
-- booked_on is copied across and kept until it's dropped later.

alter table public.routes add column if not exists first_run_day date;
alter table public.routes add column if not exists last_run_day date;

do $$
begin
  -- Only while booked_on is still the old date column (see 41)
  if (select data_type from information_schema.columns
       where table_schema = 'public' and table_name = 'routes'
         and column_name = 'booked_on') = 'date' then
    update public.routes
       set first_run_day = booked_on
     where first_run_day is null and booked_on is not null;
  end if;
end $$;

-- Check: routes with any of these dates set
select number, name, booked_on, first_run_day, last_run_day
  from public.routes
 where booked_on is not null or first_run_day is not null or last_run_day is not null
 order by number;

 -- ============================================================
-- 33. UPDATE 2026-12-22 — Route splits
-- A route made by splitting another (council splits one run into two from a
-- date) remembers which route it came from and when.

alter table public.routes add column if not exists split_from_id text;
alter table public.routes add column if not exists split_date date;

-- Check
select column_name, data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'routes'
   and column_name in ('split_from_id', 'split_date');

   -- ============================================================
-- 34. UPDATE 2026-12-23 — Weekday band set by hand on a day
-- A weekday band (e.g. an extra child Mon & Fri) moves to the nearest running
-- day when its day doesn't run. rate_band records a day set by hand:
-- a band id = that band's rate, 'none' = standard rate, null = automatic.

alter table public.attendance add column if not exists rate_band text;

-- Check
select column_name, data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'attendance'
   and column_name = 'rate_band';

   -- ============================================================
-- 35. UPDATE 2026-12-26 — Staff pool (P3-01 to P3-03, P3-07)
-- People who could drive or work as a PA for us, added by the office or by
-- themselves through a public link. The link can only call the two functions
-- below: nobody outside can read or change this table.

create table if not exists public.staff_pool (
  id               text primary key default gen_random_uuid()::text,
  user_id          uuid not null,
  name             text not null,
  phone            text not null default '',
  role             text not null default 'driver'
                   check (role in ('driver','pa','driver_pa')),
  postcode         text not null default '',
  area             text not null default '',
  town             text not null default '',
  lat              double precision,
  lng              double precision,
  vehicle_type     text not null default '',
  licence          text not null default '',   -- council, or 'none'
  notes            text not null default '',
  status           text not null default 'available'
                   check (status in ('new','available','not_now','joined')),
  source           text not null default 'office'
                   check (source in ('office','link')),
  contacts         jsonb not null default '[]'::jsonb,  -- calls and messages
  last_contact_at  timestamptz,
  link_sent_at     timestamptz,   -- last time they used the link
  new_details      jsonb,         -- sent again: waiting for the office to accept
  application_id   text,
  staff_id         text,
  created_at       bigint not null default (extract(epoch from now()) * 1000)::bigint,
  updated_at       timestamptz not null default now(),
  created_by       uuid default auth.uid(),
  updated_by       uuid
);

create index if not exists staff_pool_user_idx
  on public.staff_pool (user_id, status);

alter table public.staff_pool enable row level security;
drop policy if exists data_access on public.staff_pool;
create policy data_access on public.staff_pool
  for all to authenticated
  using ((user_id = auth.uid()) or is_workspace_member(user_id))
  with check ((user_id = auth.uid()) or is_workspace_member(user_id));
revoke all on public.staff_pool from anon;
grant select, insert, update, delete on public.staff_pool to authenticated;

drop trigger if exists trg_stamp_row on public.staff_pool;
create trigger trg_stamp_row
  before insert or update on public.staff_pool
  for each row execute function public.stamp_row();

-- New people show up straight away
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime'
                   and schemaname = 'public' and tablename = 'staff_pool') then
    alter publication supabase_realtime add table public.staff_pool;
  end if;
end $$;

-- What the public form shows: company name and the two lists, nothing else
create or replace function public.pool_form_options(p_owner uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'open',         coalesce(s.data->>'poolLinkOff', 'false') <> 'true',
    'companyName',  coalesce(s.data->>'companyName', ''),
    'vehicleTypes', s.data->'vehicleTypes',
    'councils',     s.data->'licensingAuthorities')
  from public.settings s
  where s.user_id = p_owner
  limit 1;
$$;

-- Someone adding themselves. Returns ok, invalid, busy or closed.
create or replace function public.pool_join(p_owner uuid, p_form jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_name     text := left(trim(coalesce(p_form->>'name', '')), 100);
  v_phone    text := left(trim(coalesce(p_form->>'phone', '')), 30);
  v_key      text := right(regexp_replace(v_phone, '\D', '', 'g'), 10);
  v_role     text := coalesce(p_form->>'role', '');
  v_postcode text := left(upper(trim(coalesce(p_form->>'postcode', ''))), 10);
  v_area     text := left(trim(coalesce(p_form->>'area', '')), 80);
  v_town     text := left(trim(coalesce(p_form->>'town', '')), 80);
  v_vehicle  text := left(trim(coalesce(p_form->>'vehicleType', '')), 40);
  v_licence  text := left(trim(coalesce(p_form->>'licence', '')), 60);
  v_notes    text := left(trim(coalesce(p_form->>'notes', '')), 500);
  v_lat      double precision;
  v_lng      double precision;
  v_id       text;
  v_status   text;
begin
  -- A hidden box people can't see: only automated spam fills it in
  if coalesce(p_form->>'website', '') <> '' then return 'ok'; end if;

  if not exists (select 1 from public.settings
                 where user_id = p_owner
                   and coalesce(data->>'poolLinkOff', 'false') <> 'true') then
    return 'closed';
  end if;

  if length(v_name) < 2 or length(v_key) < 10
     or v_role not in ('driver', 'pa', 'driver_pa')
     or v_area = '' or v_town = '' then
    return 'invalid';
  end if;
  if v_role = 'pa' then v_vehicle := ''; v_licence := ''; end if;
  if jsonb_typeof(p_form->'lat') = 'number'
     and jsonb_typeof(p_form->'lng') = 'number'
     and (p_form->>'lat')::numeric between 49 and 61
     and (p_form->>'lng')::numeric between -9 and 2 then
    v_lat := (p_form->>'lat')::double precision;
    v_lng := (p_form->>'lng')::double precision;
  end if;

  -- One at a time per company, so the checks below can't be raced
  perform pg_advisory_xact_lock(hashtext('pool_join' || p_owner::text));
  if (select count(*) from public.staff_pool
      where user_id = p_owner
        and link_sent_at > now() - interval '1 hour') >= 30
     or (select count(*) from public.staff_pool
         where user_id = p_owner and status = 'new') >= 300 then
    return 'busy';
  end if;

  select id, status into v_id, v_status
    from public.staff_pool
   where user_id = p_owner
     and right(regexp_replace(phone, '\D', '', 'g'), 10) = v_key
   order by created_at desc limit 1;

  if v_id is null then
    insert into public.staff_pool
      (user_id, name, phone, role, postcode, area, town, lat, lng,
       vehicle_type, licence, notes, status, source, link_sent_at)
    values
      (p_owner, v_name, v_phone, v_role, v_postcode, v_area, v_town, v_lat,
       v_lng, v_vehicle, v_licence, v_notes, 'new', 'link', now());
  elsif v_status = 'new' then
    -- Not looked at yet: their latest details replace the first ones
    update public.staff_pool set
      name = v_name, phone = v_phone, role = v_role, postcode = v_postcode,
      area = v_area, town = v_town, lat = v_lat, lng = v_lng,
      vehicle_type = v_vehicle, licence = v_licence, notes = v_notes,
      link_sent_at = now()
    where id = v_id;
  else
    -- Already in the pool: kept to one side until the office accepts them
    update public.staff_pool set
      link_sent_at = now(),
      new_details = jsonb_build_object(
        'name', v_name, 'phone', v_phone, 'role', v_role,
        'postcode', v_postcode, 'area', v_area, 'town', v_town,
        'lat', v_lat, 'lng', v_lng, 'vehicleType', v_vehicle,
        'licence', v_licence, 'notes', v_notes)
    where id = v_id;
  end if;
  return 'ok';
end $$;

revoke all on function public.pool_form_options(uuid) from public;
revoke all on function public.pool_join(uuid, jsonb) from public;
grant execute on function public.pool_form_options(uuid) to anon, authenticated;
grant execute on function public.pool_join(uuid, jsonb) to anon, authenticated;

-- Vehicle type for current staff, so they show in the same search
alter table public.staff_licences
  add column if not exists vehicle_type text not null default '';

-- Check: 26 rows (25 staff_pool columns and staff_licences.vehicle_type)
select table_name, column_name from information_schema.columns
 where table_schema = 'public'
   and (table_name = 'staff_pool'
        or (table_name = 'staff_licences' and column_name = 'vehicle_type'))
 order by table_name, ordinal_position;

 -- ============================================================
-- 36. UPDATE 2026-12-27 — Run times (P3-08)
-- When each route starts and finishes, and where, so a new route can be
-- joined to one we already run. Empty = not entered yet.

alter table public.routes add column if not exists run_times jsonb;

-- Check: 1 row, run_times | jsonb
select column_name, data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'routes'
   and column_name = 'run_times';

   -- ============================================================
-- 37. UPDATE 2026-12-29 — A claim's total must equal its days (C-53)
-- Stops a staff claim being saved, by the portal, the app or by hand in the
-- database, when its total isn't the sum of its days or an amount has no
-- date. Claims already saved can still be approved, sent back or rejected.
-- Safe to run more than once.
create or replace function public.check_claim_total()
returns trigger language plpgsql set search_path = public as $$
declare
  v_days numeric;
  v_undated int;
begin
  -- Recorded by the office: a total only, with no days listed
  if new.status = 'office_recorded' or new.invoice_amount is null then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    -- Only when the money or the days change, or a sent-back claim returns
    if not (old.status = 'recalled' and new.status = 'submitted')
       and new.route_entries is not distinct from old.route_entries
       and new.cover_entries is not distinct from old.cover_entries
       and new.invoice_amount is not distinct from old.invoice_amount then
      return new;
    end if;
  elsif exists (select 1 from staff_invoice_submissions where id = new.id) then
    -- The app saving a claim that's already there: checked as an update
    return new;
  end if;

  select coalesce(sum(amount), 0),
         count(*) filter (where amount <> 0 and coalesce(day, '') = '')
    into v_days, v_undated
  from (
    select d->>'date' as day,
           coalesce(nullif(d->>'amount', '')::numeric, 0) as amount
      from jsonb_array_elements(coalesce(new.route_entries, '[]'::jsonb)) r,
           jsonb_array_elements(coalesce(r->'days', '[]'::jsonb)
                             || coalesce(r->'weekendDays', '[]'::jsonb)) d
    union all
    select c->>'date', coalesce(nullif(c->>'amount', '')::numeric, 0)
      from jsonb_array_elements(coalesce(new.cover_entries, '[]'::jsonb)) c
  ) x;

  if v_undated > 0 then
    raise exception 'An amount has no date. Add the date worked, or remove it.';
  end if;
  if abs(v_days - new.invoice_amount) >= 0.01 then
    raise exception 'The total (£%) does not match the days entered (£%).',
      round(new.invoice_amount, 2), round(v_days, 2);
  end if;
  return new;
end $$;

drop trigger if exists trg_check_claim_total on public.staff_invoice_submissions;
create trigger trg_check_claim_total
  before insert or update on public.staff_invoice_submissions
  for each row execute function public.check_claim_total();

-- Check: 1 row
select tgname from pg_trigger where tgname = 'trg_check_claim_total';

-- ============================================================
-- 38. UPDATE 2026-12-29 — When each route was booked (P3-21)
-- The date, and the time if known, the council gave us the route. Licensing
-- booking records ask for it. Not the first run day. Empty = not entered yet.
-- Safe to run more than once.
alter table public.routes add column if not exists booked_on text;

notify pgrst, 'reload schema';

-- Check: 1 row, booked_on | text
select column_name, data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'routes'
   and column_name = 'booked_on';

   -- ============================================================
-- 39. UPDATE 2026-12-29 — Which licence a driver is using (P3-21)
-- For drivers with more than one licence: the days they started using this
-- one, e.g. ["2026-09-01"]. Empty = nobody has said yet.
-- Safe to run more than once.
alter table public.staff_licences
  add column if not exists used_from jsonb not null default '[]'::jsonb;

notify pgrst, 'reload schema';

-- Check: 1 row, used_from | jsonb
select column_name, data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'staff_licences'
   and column_name = 'used_from';

   -- ============================================================
-- 40. UPDATE 2026-12-29 — Booking records (P3-21)
-- Safe to run more than once.

-- A half day: was it the morning or the afternoon run? 'am' | 'pm'
alter table public.attendance add column if not exists half_day text;

-- A copy of each month's booking records, kept when the month is closed, so
-- a later change of address or vehicle doesn't rewrite old journeys.
create table if not exists public.booking_records (
  id          text primary key default gen_random_uuid()::text,
  user_id     uuid not null,
  month       int  not null check (month between 0 and 11),
  year        int  not null check (year between 2020 and 2100),
  records     jsonb not null default '[]'::jsonb,
  updated_at  timestamptz not null default now(),
  created_by  uuid default auth.uid(),
  updated_by  uuid
);

create unique index if not exists booking_records_user_period_uidx
  on public.booking_records (user_id, year, month);

alter table public.booking_records enable row level security;
drop policy if exists data_access on public.booking_records;
create policy data_access on public.booking_records
  for all to authenticated
  using ((user_id = auth.uid()) or is_workspace_member(user_id))
  with check ((user_id = auth.uid()) or is_workspace_member(user_id));

drop trigger if exists trg_stamp_row on public.booking_records;
create trigger trg_stamp_row
  before insert or update on public.booking_records
  for each row execute function public.stamp_row();

-- Children's names and addresses: signed-in office users only
revoke all on public.booking_records from anon;
grant select, insert, update, delete on public.booking_records to authenticated;

notify pgrst, 'reload schema';

-- Check: 2 rows, attendance half_day and booking_records records
select table_name, column_name from information_schema.columns
 where table_schema = 'public'
   and ((table_name = 'attendance' and column_name = 'half_day')
     or (table_name = 'booking_records' and column_name = 'records'))
 order by 1;

 -- ============================================================
-- 41. UPDATE 2026-12-30 — Fix "Booked on" (38 found an old column)
-- booked_on already existed as a plain date, holding the old "Booked on"
-- that became First run day in 32. So the time was dropped on save, and old
-- first run days showed as booking dates. Makes it text, and empties the
-- ones that are just the first run day. Only acts once: safe to run again.
do $$
begin
  if (select data_type from information_schema.columns
       where table_schema = 'public' and table_name = 'routes'
         and column_name = 'booked_on') = 'date' then
    update public.routes set booked_on = null
     where booked_on = first_run_day;
    alter table public.routes
      alter column booked_on type text using booked_on::text;
  end if;
end $$;

notify pgrst, 'reload schema';

-- Check: every route that still has a booked date. column_type must be text
select r.number, r.name, r.booked_on, r.first_run_day, c.data_type as column_type
  from information_schema.columns c
  left join public.routes r on r.booked_on is not null
 where c.table_schema = 'public' and c.table_name = 'routes'
   and c.column_name = 'booked_on'
 order by r.number;