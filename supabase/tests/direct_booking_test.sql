-- Holds, payments and cancellations. Everything is rolled back.
begin;
do $$
declare home uuid; r1 uuid; r2 uuid; a uuid; b uuid; c uuid; k uuid; s text; n int;
begin
  select id into home from public.stay_options where is_home;
  select id into r1 from public.stay_options where name = 'Room 1';
  select id into r2 from public.stay_options where name = 'Room 2';

  a := public.hold_stay(home, '2031-05-10', '2031-05-12', 4, 1, 'Test Guest', '+910000000001', 'g@example.com', null, 1000, 300, 20);
  if a is null then raise exception 'free dates refused'; end if;
  if public.hold_stay(r1, '2031-05-11', '2031-05-13', 2, 0, 'X', null, null, null, 100, 0, 20) is not null then raise exception 'room sold inside a held home'; end if;
  if public.hold_stay(r1, '2031-05-12', '2031-05-13', 2, 0, 'X', null, null, null, 100, 0, 20) is null then raise exception 'check-out day refused'; end if;

  -- Paying twice makes one booking.
  if public.confirm_order(a, 'pay_test1') <> 'confirmed' then raise exception 'not confirmed'; end if;
  if public.confirm_order(a, 'pay_test1') <> 'paid' then raise exception 'confirmed twice'; end if;
  select count(*) into n from public.bookings where check_in = '2031-05-10' and source = 'direct' and confirmation_code like 'WC%' and adults = 4 and children = 1;
  if n <> 1 then raise exception '% bookings', n; end if;
  if public.hold_stay(home, '2031-05-09', '2031-05-11', 2, 0, 'X', null, null, null, 100, 0, 20) is not null then raise exception 'double booking'; end if;

  -- Two rooms can share dates; the home can't join them.
  b := public.hold_stay(r1, '2031-06-01', '2031-06-03', 2, 0, 'B', null, null, null, 100, 0, 20);
  if public.hold_stay(r2, '2031-06-01', '2031-06-03', 2, 0, 'C', null, null, null, 100, 0, 20) is null then raise exception 'second room refused'; end if;
  if public.hold_stay(home, '2031-06-02', '2031-06-04', 2, 0, 'D', null, null, null, 100, 0, 20) is not null then raise exception 'home sold over rooms'; end if;

  -- A payment that lands after the hold ran out: fine if the dates are still free, otherwise refunded.
  update public.stay_orders set hold_until = now() - interval '1 minute' where id = b;
  c := public.hold_stay(r1, '2031-06-02', '2031-06-03', 2, 0, 'E', null, null, null, 100, 0, 20);
  if c is null then raise exception 'expired hold still blocks'; end if;
  if public.confirm_order(b, 'pay_test2') <> 'refund_due' then raise exception 'late payment took sold dates'; end if;
  if (select refund_amount from public.stay_orders where id = b) <> 100 then raise exception 'late payment not refunded in full'; end if;
  update public.stay_orders set hold_until = now() - interval '1 minute' where id = c;
  if public.confirm_order(c, 'pay_test3') <> 'confirmed' then raise exception 'late payment for free dates refused'; end if;

  -- Cancelling frees the dates and can't be done twice.
  if not public.cancel_order(a, 700) then raise exception 'cancel failed'; end if;
  if public.cancel_order(a, 700) then raise exception 'cancelled twice'; end if;
  select status into s from public.bookings where check_in = '2031-05-10' and source = 'direct';
  if s <> 'cancelled' then raise exception 'booking is %', s; end if;
  if public.confirm_order(a, 'pay_test1') <> 'refund_due' then raise exception 'cancelled order revived'; end if;
  if public.hold_stay(home, '2031-05-10', '2031-05-12', 2, 0, 'X', null, null, null, 100, 0, 20) is null then raise exception 'cancelled dates still blocked'; end if;

  -- The last use of a coupon goes to one person.
  insert into public.coupons (code, label, discount_percent, max_redemptions) values ('SQLTEST', 'Test', 10, 1) returning id into k;
  if public.hold_stay(r1, '2031-07-01', '2031-07-02', 2, 0, 'X', null, null, k, 100, 10, 20) is null then raise exception 'coupon hold failed'; end if;
  begin
    perform public.hold_stay(r1, '2031-07-05', '2031-07-06', 2, 0, 'X', null, null, k, 100, 10, 20);
    raise exception 'coupon oversold';
  exception when sqlstate 'WC001' then null; end;

  -- Unpaid contact details are cleared.
  update public.stay_orders set hold_until = now() - interval '2 hours' where coupon_id = k;
  perform private.clear_order_contacts();
  if (select status from public.stay_orders where coupon_id = k) <> 'expired' then raise exception 'old hold not expired'; end if;

  begin update public.stay_options set active = true where id = r2; raise exception 'room without price or calendar went on sale';
  exception when check_violation then null; end;
end $$;
rollback;
select 'all direct booking tests passed' as result;
