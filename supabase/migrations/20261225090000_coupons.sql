-- Coupons for the listing site. A guest claims a code there, then messages the host on Airbnb,
-- who sends a Special Offer by hand. Nothing here talks to Airbnb.

create table public.coupons (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique check (code ~ '^[A-Z0-9]{3,20}$'),
  label            text not null check (btrim(label) <> '' and length(label) <= 80),
  discount_percent int not null check (discount_percent between 1 and 50),
  -- The days on which the code can be claimed, not the days of the stay.
  valid_from       date not null default (now() at time zone 'Asia/Kolkata')::date,
  valid_until      date,                                  -- null: no end date
  min_nights       int not null default 1 check (min_nights between 1 and 90),
  max_guests       int not null default 15 check (max_guests between 1 and 15),
  max_redemptions  int check (max_redemptions >= 1),      -- null: no limit. Counts booked claims.
  blackout_dates   date[] not null default '{}',          -- nights the code can't be used for
  active           boolean not null default true,
  on_site          boolean not null default false,        -- shown to every visitor on the listing site
  created_by       uuid default auth.uid() references public.hosts (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint coupons_dates_sane check (valid_until >= valid_from)
);
create unique index coupons_one_on_site on public.coupons (on_site) where on_site;
create index coupons_created_by_idx on public.coupons (created_by);

create table public.coupon_claims (
  id               uuid primary key default gen_random_uuid(),
  coupon_id        uuid not null references public.coupons (id) on delete restrict,
  reference        text not null unique check (reference ~ '^[A-Z0-9]{3,20}-[A-Z0-9]{4}$'),
  check_in         date not null,
  check_out        date not null,
  guests           int not null check (guests between 1 and 15),
  -- What the guest was promised, even if the coupon is edited later.
  discount_percent int not null check (discount_percent between 1 and 50),
  -- The dashboard shows a claim still at 'claimed' after 7 days as expired.
  status           text not null default 'claimed'
                   check (status in ('claimed', 'offer_sent', 'booked', 'expired', 'rejected')),
  ip_hash          text,                                  -- keyed hash, never the address itself
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint coupon_claims_dates_sane check (check_out > check_in and check_out - check_in <= 90)
);
create index coupon_claims_coupon_id_idx on public.coupon_claims (coupon_id, status);
create index coupon_claims_created_at_idx on public.coupon_claims (created_at);

-- Putting a coupon on the site takes the previous one off.
create function private.one_coupon_on_site() returns trigger
language plpgsql set search_path = '' as $$
begin
  update public.coupons set on_site = false where on_site and id <> new.id;
  return new;
end $$;
create trigger one_coupon_on_site before insert or update on public.coupons
for each row when (new.on_site) execute function private.one_coupon_on_site();

-- Hosts only. Guests go through the claim-coupon and site-coupon functions.
do $$
declare t text;
begin
  foreach t in array array['coupons', 'coupon_claims'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('create policy "hosts read %1$s" on public.%1$I for select to authenticated
                    using ((select private.is_host()))', t);
    execute format('create policy "hosts add %1$s" on public.%1$I for insert to authenticated
                    with check ((select private.is_host()))', t);
    execute format('create policy "hosts update %1$s" on public.%1$I for update to authenticated
                    using ((select private.is_host())) with check ((select private.is_host()))', t);
    execute format('create trigger touch_updated_at before update on public.%I
                    for each row execute function private.touch_updated_at()', t);
  end loop;
end $$;
