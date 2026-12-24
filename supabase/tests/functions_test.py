#!/usr/bin/env python3
"""Calls every deployed Edge Function with good and bad input, using curl and fake data.

Run: python3 supabase/tests/functions_test.py
Creates HMTESTFN* bookings and two temporary logins, and removes them at the end.
It also clears the rate-limit counters, so don't run it while guests are checking in.
"""
import base64, json, pathlib, re, secrets, subprocess, sys, tempfile
from datetime import date, timedelta

ROOT = pathlib.Path(__file__).resolve().parents[2]
def envfile(p): return dict(l.split('=', 1) for l in (ROOT / p).read_text().splitlines() if '=' in l)
APP, FN = envfile('app/.env.local'), envfile('supabase/functions/.env')
URL, KEY = APP['VITE_SUPABASE_URL'], APP['VITE_SUPABASE_ANON_KEY']
TMP = pathlib.Path(tempfile.mkdtemp())
failures = 0

def sql(q):
    f = TMP / 'q.sql'; f.write_text(q)
    r = subprocess.run(['npx', 'supabase', 'db', 'query', '--remote', '--yes', '-o', 'json', '-f', str(f)],
                       cwd=ROOT, capture_output=True, text=True, stdin=subprocess.DEVNULL)
    if r.returncode: sys.exit('SQL failed: ' + (r.stdout + r.stderr)[-800:])
    return json.loads(r.stdout[r.stdout.index('{'):])['rows']

def curl(*args):
    out = subprocess.run(['curl', '-s', '-w', '\n%{http_code}', *args], capture_output=True, text=True).stdout
    body, code = out.rsplit('\n', 1)
    try: body = json.loads(body)
    except ValueError: pass
    return int(code), body

def call(fn, body, token=None, *extra):
    auth = ['-H', f'Authorization: Bearer {token}'] if token else []
    return curl('-X', 'POST', f'{URL}/functions/v1/{fn}', '-H', f'apikey: {KEY}', '-H', 'Content-Type: application/json',
                *auth, *extra, '-d', body if isinstance(body, str) else json.dumps(body))

def check(label, result, code, error=None, ok=lambda b: True):
    global failures
    got, body = result
    passed = got == code and (error is None or body.get('error') == error) and ok(body)
    failures += not passed
    shown = re.sub(r'(eyJ[\w-]{6})[\w.-]+', r'\1…', json.dumps(body, ensure_ascii=False))
    print(f"{'ok  ' if passed else 'FAIL'} {label}\n       {got} {shown[:230]}")
    return body if isinstance(body, dict) else {}

CLEAN = """
delete from public.coupon_claims where reference like 'FNTEST30-%';
delete from public.coupons where code = 'FNTEST30';
delete from public.access_log where host_id in (select id from auth.users where email like 'fntest-%@example.com');
delete from public.id_documents d using public.guests g, public.bookings b
  where d.guest_id = g.id and g.booking_id = b.id and b.confirmation_code like 'HMTESTFN%';
delete from public.bookings where confirmation_code like 'HMTESTFN%';
delete from auth.users where email like 'fntest-%@example.com';
delete from public.rate_limits;
select 1 as done;
"""
password = secrets.token_urlsafe(24)
def user(name): return f"""
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at,
  raw_app_meta_data, raw_user_meta_data, confirmation_token, recovery_token, email_change, email_change_token_new)
values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', 'fntest-{name}@example.com',
  extensions.crypt('{password}', extensions.gen_salt('bf')), now(), now(), now(),
  '{{"provider":"email","providers":["email"]}}', '{{}}', '', '', '', '');"""
def login(name):
    code, b = curl('-X', 'POST', f'{URL}/auth/v1/token?grant_type=password', '-H', f'apikey: {KEY}',
                   '-H', 'Content-Type: application/json', '-d', json.dumps({'email': f'fntest-{name}@example.com', 'password': password}))
    if code != 200: sys.exit(f'test login failed: {code} {b}')
    return b['access_token']

def upload(guest, side, token, data=b'fake image', ctype='image/jpeg'):
    b = check(f'create-upload-url: {side}', call('create-upload-url', {'guestId': guest, 'side': side, 'contentType': ctype, 'size': len(data)}, token), 200)
    f = TMP / 'file'; f.write_bytes(data)
    code, _ = curl('-X', 'PUT', b['uploadUrl'], '-H', f'Content-Type: {ctype}', '--data-binary', f'@{f}')
    return b['documentId'], code

day = lambda n: (date.today() + timedelta(days=n)).isoformat()
details = {'fullName': 'Test Tester', 'phone': '+91 00000 00001', 'email': 'guest@example.com', 'homeAddress': '1 Test Street',
           'arrivalWindow': '3–5 PM', 'purpose': 'Holiday', 'comingFrom': 'Mumbai'}
sign = {'rulesAccepted': True, 'dataConsent': True, 'signedName': 'test tester'}

try:
    sql(CLEAN)
    sql(user('host') + user('stranger') + f"""
      insert into public.hosts (id, name, email, role) select id, 'Fn Test', email, 'staff' from auth.users where email = 'fntest-host@example.com';
      insert into public.bookings (confirmation_code, lead_last_name, check_in, check_out, adults) values
        ('HMTESTFN01', 'Tester', '{day(5)}', '{day(7)}', 2), ('HMTESTFN02', 'Tester', '{day(-9)}', '{day(-7)}', 1);
      select 1 as ok;""")

    print('\n--- lookup-booking')
    check('bad: empty input', call('lookup-booking', {}), 400, 'invalid_input')
    check('bad: not JSON', call('lookup-booking', '{oops'), 400, 'invalid_json')
    check('bad: right code, wrong last name', call('lookup-booking', {'confirmationCode': 'HMTESTFN01', 'lastName': 'Wrong'}), 404, 'no_match')
    check('bad: stay already ended', call('lookup-booking', {'confirmationCode': 'HMTESTFN02', 'lastName': 'Tester'}), 410, 'stay_ended')
    T = check('good: any letter case', call('lookup-booking', {'confirmationCode': 'hmtestfn01', 'lastName': ' TESTER '}), 200, ok=lambda b: b['booking']['adults'] == 2)['token']
    U = check('good: unknown code starts an unmatched booking', call('lookup-booking', {'confirmationCode': 'HMTESTFN03', 'lastName': 'Newcomer'}), 200, ok=lambda b: b['booking']['needsStayDetails'])['token']

    print('\n--- save-details')
    check('bad: no token', call('save-details', details), 401, 'session_expired')
    h, p, s = T.split('.'); forged = json.loads(base64.urlsafe_b64decode(p + '==')); forged['exp'] += 99999
    fp = base64.urlsafe_b64encode(json.dumps(forged).encode()).decode().rstrip('=')
    check('bad: tampered token', call('save-details', details, f'{h}.{fp}.{s}'), 401, 'session_expired')
    check('bad: invalid email and phone', call('save-details', {**details, 'email': 'nope', 'phone': '12'}, T), 400, 'invalid_input')
    check('bad: save-guests before details', call('save-guests', {'guests': [{'fullName': 'A', 'nationality': 'indian', 'docType': 'passport'}]}, T), 409, 'details_first')
    lead = check('good', call('save-details', details, T), 200)['leadGuestId']
    check('bad: unmatched booking without dates', call('save-details', details, U), 400, 'stay_required')
    check('bad: check-out before check-in', call('save-details', {**details, 'stay': {'checkIn': day(5), 'checkOut': day(4), 'adults': 1}}, U), 400, 'bad_dates')
    check('good: unmatched booking with dates', call('save-details', {**details, 'stay': {'checkIn': day(5), 'checkOut': day(6), 'adults': 1}}, U), 200)

    print('\n--- save-guests')
    g1 = {'fullName': 'Test Tester', 'nationality': 'indian', 'docType': 'masked_aadhaar'}
    g2 = {'fullName': 'Foreign Tester', 'nationality': 'foreign', 'country': 'Germany', 'docType': 'passport_visa'}
    check('bad: one guest for a 2-adult booking', call('save-guests', {'guests': [g1]}, T), 400, 'wrong_guest_count')
    check('bad: Aadhaar for a foreign guest', call('save-guests', {'guests': [g1, {**g2, 'docType': 'masked_aadhaar'}]}, T), 400, 'invalid_input')
    check("bad: another booking's guest id", call('save-guests', {'guests': [{**g1, 'id': lead}]}, U), 400, 'unknown_guest')
    ids = [g['id'] for g in check('good', call('save-guests', {'guests': [g1, g2]}, T), 200)['guests']]
    again = check('good: saving again keeps the same guests', call('save-guests', {'guests': [g1, g2]}, T), 200, ok=lambda b: [g['id'] for g in b['guests']] == ids)

    print('\n--- create-upload-url')
    ask = {'guestId': ids[0], 'side': 'front', 'contentType': 'image/jpeg', 'size': 100}
    check('bad: wrong file type', call('create-upload-url', {**ask, 'contentType': 'text/html'}, T), 400, 'invalid_input')
    check('bad: over 10 MB', call('create-upload-url', {**ask, 'size': 11_000_000}, T), 400, 'invalid_input')
    check('bad: visa page for an Indian guest', call('create-upload-url', {**ask, 'side': 'visa_page'}, T), 400, 'wrong_side')
    check("bad: another booking's guest", call('create-upload-url', ask, U), 404, 'unknown_guest')
    d = check('url only, nothing uploaded', call('create-upload-url', ask, T), 200)['documentId']
    check('bad: confirm a file that never arrived', call('create-upload-url', {'confirmDocumentId': d}, T), 409, 'not_uploaded')
    check('bad: submit with IDs missing', call('submit-checkin', sign, T), 409, 'guests_missing')
    doc, code = upload(ids[0], 'front', T, b'x', 'image/jpeg')
    b = check('       ask for jpeg, send html', call('create-upload-url', {**ask, 'side': 'back'}, T), 200)
    (TMP / 'h').write_text('<script>')
    check('bad: storage refuses a disguised file type', curl('-X', 'PUT', b['uploadUrl'], '-H', 'Content-Type: text/html', '--data-binary', f"@{TMP/'h'}"), 400)
    first = None
    for g, side in [(ids[0], 'front'), (ids[0], 'front'), (ids[0], 'back'), (ids[1], 'passport_page'), (ids[1], 'visa_page')]:
        doc, code = upload(g, side, T)
        check(f'       uploaded ({code}) and confirmed', call('create-upload-url', {'confirmDocumentId': doc}, T), 200 if code == 200 else -1)
        first = first or doc
    r = sql(f"select (select count(*) from storage.objects where bucket_id='guest-ids' and name like '%{ids[0]}%') files, (select deleted_at is not null from public.id_documents where id='{first}') replaced")[0]
    check('replaced photo is deleted, nothing left over', (200, r), 200, ok=lambda b: b['replaced'] and b['files'] <= 3)

    print('\n--- submit-checkin')
    check('bad: consent not ticked', call('submit-checkin', {**sign, 'dataConsent': False}, T), 400, 'invalid_input')
    check('bad: signature is a different name', call('submit-checkin', {**sign, 'signedName': 'Someone Else'}, T), 400, 'signature_mismatch')
    check('good: foreign guest, so a visa check opens', call('submit-checkin', sign, T), 200, ok=lambda b: b['status'] == 'visa_check')
    check('bad: submit twice', call('submit-checkin', sign, T), 409, 'already_checked_in')
    check('bad: edit after submitting', call('save-details', details, T), 409, 'already_checked_in')
    check('looking up again gives no edit token', call('lookup-booking', {'confirmationCode': 'HMTESTFN01', 'lastName': 'Tester'}), 200, ok=lambda b: b['token'] is None)

    print('\n--- get-id-url')
    host, stranger = login('host'), login('stranger')
    check('bad: not signed in', call('get-id-url', {'documentId': doc}), 401, 'not_signed_in')
    check('bad: guest token', call('get-id-url', {'documentId': doc}, T), 401, 'not_signed_in')
    check('bad: signed in but not a host', call('get-id-url', {'documentId': doc}, stranger), 403, 'not_a_host')
    link = check('good: host', call('get-id-url', {'documentId': doc}, host), 200, ok=lambda b: b['expiresIn'] == 300).get('url', '')
    check('       the link opens the file', curl(link), 200, ok=lambda b: b == 'fake image')
    n = sql(f"select count(*) n from public.access_log where id_document_id='{doc}'")[0]
    check('exactly one view logged', (200, n), 200, ok=lambda b: b['n'] == 1)

    print('\n--- site-coupon')
    check('good: one coupon or none', call('site-coupon', {}), 200, ok=lambda b: b['coupon'] is None or set(b['coupon']) == {'code', 'discount_percent'})

    print('\n--- claim-coupon')
    sql("delete from public.rate_limits; insert into public.coupons (code, label, discount_percent, max_guests) values ('FNTEST30', 'Fn test', 30, 4); select 1 as ok;")
    want = {'code': 'fntest30', 'check_in': day(20), 'check_out': day(22), 'guests': 2}
    check('good: any letter case', call('claim-coupon', want), 200, ok=lambda b: b['reference'].startswith('FNTEST30-') and b['discount_percent'] == 30)
    check('bad: unknown code', call('claim-coupon', {**want, 'code': 'FNNOPE'}), 404, 'invalid_code')
    check('bad: too many guests', call('claim-coupon', {**want, 'guests': 5}), 400, 'too_many_guests')
    for table in ('coupons', 'coupon_claims'):
        check(f'bad: {table} read without signing in', curl(f'{URL}/rest/v1/{table}?select=*', '-H', f'apikey: {KEY}'), 401)
    sql("update public.coupons set active = false where code = 'FNTEST30'; select 1 as ok;")
    check('bad: paused code looks unknown', call('claim-coupon', want), 404, 'invalid_code')
    codes = [call('claim-coupon', {**want, 'code': f'FNGUESS{i}'})[0] for i in range(7)]
    check('11th try in an hour is blocked', (200, codes), 200, ok=lambda b: b == [404] * 6 + [429])

    print('\n--- purge-expired-ids')
    cron = ('-H', f"x-cron-secret: {FN['CRON_SECRET']}")
    check('bad: no secret', call('purge-expired-ids', {}), 401, 'unauthorized')
    check('bad: wrong secret', call('purge-expired-ids', {}, None, '-H', 'x-cron-secret: nope'), 401, 'unauthorized')
    sql("update public.bookings set check_in = current_date - 202, check_out = current_date - 200 where confirmation_code = 'HMTESTFN01'; select 1 as ok;")
    check('good: stay ended over 6 months ago', call('purge-expired-ids', {}, None, *cron), 200, ok=lambda b: b['filesDeleted'] >= 4 and b['bookingsDeleted'] == 1)
    check('host can no longer open the ID', call('get-id-url', {'documentId': doc}, host), 404, 'not_found')
    r = sql("""select (select count(*) from storage.objects where bucket_id='guest-ids') files_left,
      (select count(*) from public.bookings where confirmation_code='HMTESTFN01') + (select count(*) from public.guests where full_name='Foreign Tester') records_left,
      (select count(*) from public.id_documents d join public.guests g on g.id=d.guest_id where g.booking_id='00000000-0000-4000-8000-000000000001' and d.deleted_at is null) other_booking_docs""")[0]
    check('files and the whole booking gone, other bookings untouched', (200, r), 200, ok=lambda b: (b['files_left'], b['records_left'], b['other_booking_docs']) == (0, 0, 4))

    print('\n--- CORS and rate limits')
    def allowed(origin):
        out = subprocess.run(['curl', '-s', '-D-', '-o', '/dev/null', '-X', 'OPTIONS', f'{URL}/functions/v1/lookup-booking', '-H', f'Origin: {origin}',
                              '-H', 'Access-Control-Request-Method: POST'], capture_output=True, text=True).stdout.lower()
        m = re.search(r'access-control-allow-origin: (\S+)', out); return m and m[1]
    for o, want in [('https://checkin.worlicottage.com', True), ('http://localhost:5173', True), ('https://evil.example', False)]:
        a = allowed(o); check(f"{'allows' if want else 'refuses'} {o}", (200, {'allow': a}), 200, ok=lambda b: (a == o) == want and a != '*')
    sql('delete from public.rate_limits; select 1 as ok;')
    codes = [call('lookup-booking', {'confirmationCode': 'HMTEST0001', 'lastName': f'Guess{i}'}, None,
                  '-H', f'X-Forwarded-For: 10.0.0.{i}')[0] for i in range(12)]
    check('11th guess is blocked, even with a faked IP address', (200, codes), 200, ok=lambda b: b == [404] * 10 + [429] * 2)
finally:
    sql(CLEAN)
left = sql("select (select count(*) from public.bookings) bookings, (select count(*) from auth.users) users, (select count(*) from storage.objects) files")[0]
print('\nafter cleanup:', left)
print('ALL PASSED' if not failures else f'{failures} FAILED'); sys.exit(bool(failures))
