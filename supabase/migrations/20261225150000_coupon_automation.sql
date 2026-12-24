-- Coupons look after themselves, apart from the two steps the host does on Airbnb.

-- The host's normal prices, in whole rupees. One row. Used to work out offers; never shown on the listing site.
create table public.stay_prices (
  id            uuid primary key default gen_random_uuid(),
  singleton     boolean not null default true unique check (singleton),
  weekday_price int not null check (weekday_price between 1 and 10000000),
  weekend_price int not null check (weekend_price between 1 and 10000000),  -- Friday and Saturday nights
  cleaning_fee  int not null default 0 check (cleaning_fee between 0 and 10000000),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table public.stay_prices enable row level security;
revoke all on public.stay_prices from anon, authenticated;
grant all on public.stay_prices to service_role;
grant select, insert, update on public.stay_prices to authenticated;
create policy "hosts read stay_prices" on public.stay_prices for select to authenticated using ((select private.is_host()));
create policy "hosts add stay_prices" on public.stay_prices for insert to authenticated with check ((select private.is_host()));
create policy "hosts update stay_prices" on public.stay_prices for update to authenticated
  using ((select private.is_host())) with check ((select private.is_host()));
create trigger touch_updated_at before update on public.stay_prices
for each row execute function private.touch_updated_at();

-- The booking a claim turned into.
alter table public.coupon_claims add column booking_id uuid unique references public.bookings (id) on delete set null;

-- Airbnb's emails don't mention the coupon, so a claim is matched by its exact dates. The whole home can only be
-- booked once for those dates. If several people claimed them, the one who was sent an offer comes first.
create function private.match_coupon_claim() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'cancelled' then
    update public.coupon_claims set status = 'expired', booking_id = null where booking_id = new.id and status = 'booked';
  elsif new.source = 'airbnb' and new.status <> 'unmatched'
    and not exists (select 1 from public.coupon_claims where booking_id = new.id) then
    update public.coupon_claims set status = 'booked', booking_id = new.id where id = (
      select c.id from public.coupon_claims c
      where c.check_in = new.check_in and c.check_out = new.check_out and c.created_at <= new.created_at
        and c.status in ('claimed', 'offer_sent', 'expired')
      order by (c.status = 'offer_sent') desc, (c.guests = new.adults) desc, c.created_at desc limit 1);
  end if;
  return null;
end $$;
create trigger match_coupon_claim after insert or update of status, source, check_in, check_out on public.bookings
for each row execute function private.match_coupon_claim();

-- 21:00 UTC is 02:30 in India.
select cron.schedule('expire-coupon-claims', '0 21 * * *', $$
  update public.coupon_claims set status = 'expired'
  where (status = 'claimed' and created_at < now() - interval '7 days')
     or (status = 'offer_sent' and updated_at < now() - interval '7 days')$$);
