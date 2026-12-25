-- Booking and paying on the listing site. Money is in whole rupees.

-- What can be booked: the whole home and each room. Shown on the site once it is active and has prices.
create table public.stay_options (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (btrim(name) <> '' and length(name) <= 60),
  is_home       boolean not null default false,
  -- The Airbnb listing number, which ties the option to its Airbnb calendar.
  listing       text unique check (listing ~ '^[0-9]{5,25}$'),
  max_guests    int not null check (max_guests between 1 and 15),
  weekday_price int check (weekday_price between 1 and 1000000),   -- Sunday to Thursday nights
  weekend_price int check (weekend_price between 1 and 1000000),   -- Friday and Saturday nights
  cleaning_fee  int not null default 0 check (cleaning_fee between 0 and 1000000),
  active        boolean not null default false,
  sort          int not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  -- Without a calendar or a price it can't be sold.
  constraint stay_options_sellable
    check (not active or (listing is not null and weekday_price is not null and weekend_price is not null))
);
create unique index stay_options_one_home on public.stay_options (is_home) where is_home;

insert into public.stay_options (name, is_home, listing, max_guests, sort) values ('Whole home', true, '1830361434294852387', 15, 0);
insert into public.stay_options (name, max_guests, sort) select 'Room ' || n, 2, n from generate_series(1, 5) n;

-- Prices saved for the Airbnb offers become the whole home's prices.
update public.stay_options o set weekday_price = p.weekday_price, weekend_price = p.weekend_price, cleaning_fee = p.cleaning_fee
from public.stay_prices p where o.is_home and p.weekday_price <= 1000000 and p.weekend_price <= 1000000 and p.cleaning_fee <= 1000000;
drop table public.stay_prices;

-- Which part of the place a direct booking holds. Null: all of it, as before.
alter table public.bookings add column stay_option_id uuid references public.stay_options (id) on delete restrict;

create table public.stay_orders (
  id                 uuid primary key default gen_random_uuid(),
  stay_option_id     uuid not null references public.stay_options (id) on delete restrict,
  check_in           date not null,
  check_out          date not null,
  adults             int not null check (adults between 1 and 15),
  children           int not null default 0 check (children between 0 and 14),
  -- Cleared with the booking; the amounts stay for the accounts.
  guest_name         text,
  phone              text,
  email              text,
  coupon_id          uuid references public.coupons (id) on delete restrict,
  stay_amount        int not null check (stay_amount > 0),          -- nights plus cleaning
  discount_amount    int not null default 0 check (discount_amount >= 0),
  total_amount       int not null check (total_amount > 0),
  -- held: waiting for payment. refund_due: money to give back. cancelled: cancelled without a refund.
  status             text not null default 'held'
                     check (status in ('held', 'expired', 'paid', 'refund_due', 'refunded', 'cancelled')),
  hold_until         timestamptz not null,
  payment_link_id    text unique,
  payment_link_url   text,
  payment_id         text unique,
  booking_id         uuid unique references public.bookings (id) on delete set null,
  refund_amount      int check (refund_amount between 0 and total_amount),
  refund_id          text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint stay_orders_dates_sane check (check_out > check_in and check_out - check_in <= 90),
  constraint stay_orders_sum check (total_amount = stay_amount - discount_amount),
  constraint stay_orders_paid check (status not in ('paid', 'refund_due', 'refunded', 'cancelled') or payment_id is not null)
);
create index stay_orders_dates_idx on public.stay_orders (check_in, check_out) where status in ('held', 'paid');
create index stay_orders_coupon_idx on public.stay_orders (coupon_id);

do $$
declare t text;
begin
  foreach t in array array['stay_options', 'stay_orders'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy "hosts read %1$s" on public.%1$I for select to authenticated using ((select private.is_host()))', t);
    execute format('create trigger touch_updated_at before update on public.%I for each row execute function private.touch_updated_at()', t);
  end loop;
end $$;
-- Hosts set names, prices and calendars. Orders only change through the server, because they stand for money.
grant update (name, listing, max_guests, weekday_price, weekend_price, cleaning_fee, active) on public.stay_options to authenticated;
create policy "hosts update stay_options" on public.stay_options for update to authenticated
  using ((select private.is_host())) with check ((select private.is_host()));

-- True if a direct booking or someone else's hold is in the way. The whole home and any room exclude each other.
-- Airbnb's calendars are checked by the function that calls this.
create function private.stay_taken(p_option uuid, p_check_in date, p_check_out date, p_except uuid) returns boolean
language sql stable set search_path = '' as $$
  with wanted as (select id, is_home from public.stay_options where id = p_option),
  held as (
    select b.stay_option_id as option_id from public.bookings b
    where b.source = 'direct' and b.status <> 'cancelled' and b.check_in < p_check_out and b.check_out > p_check_in
    union all
    select o.stay_option_id from public.stay_orders o
    where o.status = 'held' and o.hold_until > now() and o.id is distinct from p_except
      and o.check_in < p_check_out and o.check_out > p_check_in)
  select exists (select 1 from held h cross join wanted w left join public.stay_options s on s.id = h.option_id
                 where h.option_id is null or w.is_home or s.is_home or h.option_id = w.id);
$$;

-- Holds the dates while the guest pays. Returns the order, or null if the dates have just gone.
create function public.hold_stay(
  p_option uuid, p_check_in date, p_check_out date, p_adults int, p_children int, p_name text, p_phone text, p_email text,
  p_coupon uuid, p_stay_amount int, p_discount_amount int, p_minutes int
) returns uuid
language plpgsql set search_path = '' as $$
declare v_id uuid; v_max int;
begin
  -- One at a time, so two people can't take the same dates or the last use of a coupon together.
  perform pg_advisory_xact_lock(7260001);
  if private.stay_taken(p_option, p_check_in, p_check_out, null) then return null; end if;
  if p_coupon is not null then
    select max_redemptions into v_max from public.coupons where id = p_coupon;
    if v_max is not null and public.coupon_uses(p_coupon) >= v_max then raise exception 'coupon used up' using errcode = 'WC001'; end if;
  end if;
  insert into public.stay_orders (stay_option_id, check_in, check_out, adults, children, guest_name, phone, email, coupon_id,
    stay_amount, discount_amount, total_amount, hold_until)
  values (p_option, p_check_in, p_check_out, p_adults, p_children, p_name, p_phone, p_email, p_coupon,
    p_stay_amount, p_discount_amount, p_stay_amount - p_discount_amount, now() + make_interval(mins => p_minutes))
  returning id into v_id;
  return v_id;
end $$;

-- Paid bookings, unfinished holds, and bookings made through the earlier Airbnb offers.
create function public.coupon_uses(p_coupon uuid) returns int
language sql stable set search_path = '' as $$
  select ((select count(*) from public.stay_orders where coupon_id = p_coupon
             and (status = 'paid' or (status = 'held' and hold_until > now())))
        + (select count(*) from public.coupon_claims where coupon_id = p_coupon and status = 'booked'))::int;
$$;

-- Turns a payment into a booking, once, however often it's reported. If the hold had run out and the dates have
-- gone, the money has to go back instead. Returns confirmed | refund_due | the order's status if already settled.
create function public.confirm_order(p_order uuid, p_payment text) returns text
language plpgsql set search_path = '' as $$
declare o public.stay_orders; v_booking uuid;
begin
  perform pg_advisory_xact_lock(7260001);
  select * into o from public.stay_orders where id = p_order for update;
  if not found then raise exception 'order not found' using errcode = 'P0002'; end if;
  if o.status not in ('held', 'expired') then return o.status; end if;
  if private.stay_taken(o.stay_option_id, o.check_in, o.check_out, o.id) then
    update public.stay_orders set status = 'refund_due', payment_id = p_payment, refund_amount = total_amount where id = o.id;
    return 'refund_due';
  end if;
  insert into public.bookings (source, lead_name, check_in, check_out, adults, children, contact_phone, stay_option_id)
  values ('direct', o.guest_name, o.check_in, o.check_out, o.adults, o.children, o.phone, o.stay_option_id) returning id into v_booking;
  update public.stay_orders set status = 'paid', payment_id = p_payment, booking_id = v_booking where id = o.id;
  return 'confirmed';
end $$;

-- Cancels a paid booking and records what to give back. The refund itself is made by the caller.
-- Returns false if it was already cancelled, so nobody is refunded twice.
create function public.cancel_order(p_order uuid, p_refund int) returns boolean
language plpgsql set search_path = '' as $$
declare v_booking uuid;
begin
  perform pg_advisory_xact_lock(7260001);
  update public.stay_orders set status = case when p_refund > 0 then 'refund_due' else 'cancelled' end, refund_amount = p_refund
  where id = p_order and status = 'paid' returning booking_id into v_booking;
  if not found then return false; end if;
  update public.bookings set status = 'cancelled' where id = v_booking;
  return true;
end $$;

do $$
declare f text;
begin
  foreach f in array array['hold_stay(uuid,date,date,int,int,text,text,text,uuid,int,int,int)', 'coupon_uses(uuid)', 'confirm_order(uuid,text)', 'cancel_order(uuid,int)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
grant usage on schema private to service_role;
grant execute on function private.stay_taken(uuid, date, date, uuid) to service_role;

-- Contact details go when the booking does, or after a day if nobody paid.
create function private.clear_order_contacts() returns void
language sql set search_path = '' as $$
  update public.stay_orders set status = 'expired' where status = 'held' and hold_until < now() - interval '1 hour';
  update public.stay_orders set guest_name = null, phone = null, email = null
  where guest_name is not null and ((status = 'expired' and updated_at < now() - interval '1 day')
    or (status <> 'held' and (check_out + interval '6 months')::date < current_date));
$$;
revoke all on function private.clear_order_contacts() from public;
select cron.schedule('clear-order-contacts', '15 21 * * *', 'select private.clear_order_contacts()');

-- Coupons are now used on the site, so nothing matches or expires Airbnb claims any more. The old claims are kept.
drop trigger match_coupon_claim on public.bookings;
drop function private.match_coupon_claim();
select cron.unschedule('expire-coupon-claims');
