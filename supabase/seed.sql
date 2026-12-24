-- Fake data only. Safe to run twice.
insert into public.bookings (id, confirmation_code, source, lead_name, check_in, check_out, adults, status, arrival_window, purpose, coming_from) values
  ('00000000-0000-4000-8000-000000000001', 'HMTEST0001', 'airbnb', 'Test Guest',    current_date + 3,  current_date + 6,  2, 'checked_in', '3–5 PM', 'Holiday', 'Mumbai'),
  ('00000000-0000-4000-8000-000000000002', 'HMTEST0002', 'airbnb', 'Thomas Sample', current_date + 7,  current_date + 9,  2, 'visa_check', '5–7 PM', 'Holiday', 'Berlin'),
  ('00000000-0000-4000-8000-000000000003', 'HMTEST0003', 'direct', 'Demo Guest',    current_date + 10, current_date + 12, 3, 'link_sent',  null, null, null)
on conflict do nothing;

insert into public.guests (id, booking_id, full_name, is_lead, nationality, country, doc_type, phone, email, home_address) values
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000001', 'Test Guest',    true,  'indian',  'India',   'masked_aadhaar',  '+910000000001', 'guest1@example.com', '1 Test Street, Mumbai'),
  ('00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000001', 'Second Guest',  false, 'indian',  'India',   'driving_licence', null, null, null),
  ('00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000002', 'Thomas Sample', true,  'foreign', 'Germany', 'passport_visa',   '+490000000002', 'guest2@example.com', '2 Test Street, Berlin'),
  ('00000000-0000-4000-8000-000000000022', '00000000-0000-4000-8000-000000000002', 'Clara Sample',  false, 'foreign', 'Germany', 'passport_visa',   null, null, null)
on conflict do nothing;

-- Rows only: no files exist behind these paths.
insert into public.id_documents (guest_id, doc_type, side, storage_path, uploaded_at)
select g.id, g.doc_type, s.side, g.booking_id || '/' || g.id || '/' || s.side || '-seed.jpg', now()
from public.guests g
join lateral unnest(case when g.nationality = 'foreign' then array['passport_page', 'visa_page'] else array['front', 'back'] end) as s(side) on true
where g.booking_id in ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002')
on conflict do nothing;

insert into public.consents (id, booking_id, rules_accepted, data_consent, signed_name, consent_text_version) values
  ('00000000-0000-4000-8000-000000000031', '00000000-0000-4000-8000-000000000001', true, true, 'Test Guest',    'seed'),
  ('00000000-0000-4000-8000-000000000032', '00000000-0000-4000-8000-000000000002', true, true, 'Thomas Sample', 'seed')
on conflict do nothing;

insert into public.visa_checks (booking_id) values ('00000000-0000-4000-8000-000000000002')
on conflict do nothing;

insert into public.coupons (id, code, label, discount_percent, min_nights, max_guests, on_site) values
  ('00000000-0000-4000-8000-000000000041', 'TEST30', 'Test coupon', 30, 1, 15, true)
on conflict do nothing;
