// Roda a migração real em Postgres (PGlite/WASM) com um stub mínimo do schema `auth` do Supabase.
// node --test tests/db.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';

const db = new PGlite({ extensions: { btree_gist } });
const U1 = '11111111-1111-1111-1111-111111111111', U2 = '22222222-2222-2222-2222-222222222222';

async function as(role, sub, fn) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claim.role', $2, false)`, [sub || '', role]);
  await db.exec(`set role ${role}`);
  try { return await fn(); } finally { await db.exec('reset role'); }
}
const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const ymd = (d) => d.toISOString().slice(0, 10);
// próxima quarta-feira com folga de 2+ dias
const day = (() => { const d = new Date(); d.setUTCDate(d.getUTCDate() + 2); while (d.getUTCDay() !== 3) d.setUTCDate(d.getUTCDate() + 1); return ymd(d); })();
let shop1, prof1, svc1, shop2;

test('migração aplica', async () => {
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth; create schema extensions;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;
    grant usage on schema auth to anon, authenticated, service_role;
  `);
  await db.exec(readFileSync(new URL('../supabase/migrations/20261209000001_core.sql', import.meta.url), 'utf8'));
  await db.exec(readFileSync(new URL('../supabase/migrations/20261209000004_app_support.sql', import.meta.url), 'utf8'));
  await db.exec(readFileSync(new URL('../supabase/migrations/20261209000005_security_hardening.sql', import.meta.url), 'utf8'));
  await db.exec(readFileSync(new URL('../supabase/migrations/20261209000006_finance_by_payment_date.sql', import.meta.url), 'utf8'));
  await db.exec(readFileSync(new URL('../supabase/migrations/20261209000007_review_fixes.sql', import.meta.url), 'utf8'));
  await db.exec(readFileSync(new URL('../supabase/migrations/20261209000008_performance.sql', import.meta.url), 'utf8'));
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'joao@x.com', '{"full_name":"João Silva"}'), ($2, 'ana@y.com', '{}')`, [U1, U2]);
  assert.equal((await one(`select full_name from profiles where id = $1`, [U1])).full_name, 'João Silva');
});

test('onboarding cria barbearia isolada por dono', async () => {
  const r1 = await as('authenticated', U1, () => one(`select create_shop('Barbearia do João', 'João Cortes', 'joao-cortes', 'São Paulo', '+5511987654321') r`));
  shop1 = r1.r.shop_id; prof1 = r1.r.professional_id;
  const r2 = await as('authenticated', U2, () => one(`select create_shop('Studio Ana', 'Ana', 'studio-ana') r`));
  shop2 = r2.r.shop_id;
  svc1 = (await as('authenticated', U1, () => one(`insert into services (shop_id, name, price_cents, duration_min) values ($1, 'Corte degradê', 5500, 45) returning id`, [shop1]))).id;
  // slug duplicado é barrado
  await assert.rejects(as('authenticated', U2, () => db.query(`select create_shop('X', 'Y', 'joao-cortes')`)));
});

test('RLS: barbeiro de outra barbearia não lê nem escreve', async () => {
  // serviços publicados são públicos por design; dados internos não
  const seen = await as('authenticated', U2, () => db.query(`select id from clients where shop_id = $1 union all select id from appointments where shop_id = $1`, [shop1]));
  assert.equal(seen.rows.length, 0);
  await db.query(`insert into services (shop_id, name, price_cents, duration_min, active) values ($1, 'Oculto', 100, 30, false)`, [shop1]);
  const hidden = await as('authenticated', U2, () => db.query(`select id from services where shop_id = $1 and not active`, [shop1]));
  assert.equal(hidden.rows.length, 0);
  await assert.rejects(as('authenticated', U2, () => db.query(`insert into services (shop_id, name, price_cents, duration_min) values ($1, 'Hack', 1, 30)`, [shop1])), /row-level security/);
  const upd = await as('authenticated', U2, () => db.query(`update shops set name = 'Hack' where id = $1`, [shop1]));
  assert.equal(upd.affectedRows ?? 0, 0);
  assert.equal((await one(`select name from shops where id = $1`, [shop1])).name, 'Barbearia do João');
});

test('anon: vê página pública e horários, nunca a tabela de agendamentos', async () => {
  const page = await as('anon', null, () => one(`select display_name, shop_name from public_pages where slug = 'joao-cortes'`));
  assert.equal(page.display_name, 'João Cortes');
  await assert.rejects(as('anon', null, () => db.query(`select * from appointments`)), /permission denied/);
  await assert.rejects(as('anon', null, () => db.query(`select auto_confirm from shops`)), /permission denied/);
  await assert.rejects(as('anon', null, () => db.query(`select user_id from professionals`)), /permission denied/);
  const svcs = await as('anon', null, () => db.query(`select name from public_services`));
  assert.equal(svcs.rows.length, 1);
  const team = await as('anon', null, () => db.query(`select slug from public_team`));
  assert.ok(team.rows.length >= 1);
  const hrs = await as('anon', null, () => db.query(`select count(*)::int n from public_hours where professional_id = $1`, [prof1]));
  assert.equal(hrs.rows[0].n, 7);
  await assert.rejects(as('anon', null, () => db.query(`select * from clients`)), /permission denied/);
  const slots = await as('anon', null, () => db.query(`select to_char(start_at at time zone 'America/Sao_Paulo', 'HH24:MI') t from get_available_slots($1, $2, $3)`, [prof1, svc1, day]));
  const t = slots.rows.map((r) => r.t);
  assert.equal(t[0], '09:00');
  assert.ok(t.includes('11:15') && !t.includes('11:30'), 'respeita almoço 12-13 com serviço de 45 min');
  assert.equal(t.at(-1), '18:15');
});

let token;
test('reserva atômica: segunda reserva no mesmo horário é recusada', async () => {
  const start = (await one(`select ($1::date + time '10:00') at time zone 'America/Sao_Paulo' as s`, [day])).s;
  const r = await as('anon', null, () => one(`select book_appointment($1, $2, $3, 'Lucas Souza', '+5511912345678', true) r`, [prof1, svc1, start]));
  token = r.r.token; assert.equal(r.r.status, 'confirmed');
  await assert.rejects(as('anon', null, () => db.query(`select book_appointment($1, $2, $3, 'Rafael', '+5511912340000')`, [prof1, svc1, start])), /slot_unavailable/);
  // 10:30 também colide (45 min)
  const s2 = (await one(`select ($1::date + time '10:30') at time zone 'America/Sao_Paulo' as s`, [day])).s;
  await assert.rejects(as('anon', null, () => db.query(`select book_appointment($1, $2, $3, 'Rafael', '+5511912340000')`, [prof1, svc1, s2])), /slot_unavailable/);
  // inserção direta concorrente (sem passar pela RPC) esbarra na exclusion constraint
  const c = (await one(`select id from clients where shop_id = $1`, [shop1])).id;
  await assert.rejects(db.query(`insert into appointments (shop_id, professional_id, service_id, client_id, start_at, end_at, busy_until, price_cents)
    values ($1, $2, $3, $4, $5::timestamptz + interval '15 min', $5::timestamptz + interval '45 min', $5::timestamptz, 5500)`, [shop1, prof1, svc1, c, start]), /appointments_no_overlap/);
  // notificação in-app e jobs criados
  assert.equal((await one(`select count(*)::int n from notifications where shop_id = $1 and kind = 'new_booking'`, [shop1])).n, 1);
  const jobs = (await db.query(`select kind from notification_jobs order by kind`)).rows.map((x) => x.kind);
  assert.ok(jobs.includes('reminder_24h') && jobs.includes('reminder_1h') && jobs.includes('confirmation') && jobs.includes('barber_new'));
  // telefone inválido
  await assert.rejects(as('anon', null, () => db.query(`select book_appointment($1, $2, $3, 'Zé', '11999')`, [prof1, svc1, s2])), /invalid_phone/);
});

test('link seguro: consulta sem telefone, reagenda e cancela', async () => {
  const b = (await as('anon', null, () => one(`select get_booking($1) b`, [token]))).b;
  assert.equal(b.client_first_name, 'Lucas'); assert.equal(b.phone, undefined);
  assert.equal((await as('anon', null, () => one(`select get_booking('errado') b`))).b, null);
  const ns = (await one(`select ($1::date + time '15:00') at time zone 'America/Sao_Paulo' as s`, [day])).s;
  await as('anon', null, () => db.query(`select reschedule_booking($1, $2)`, [token, ns]));
  assert.equal((await one(`select count(*)::int n from notification_jobs where kind = 'reminder_1h' and status = 'pending'`)).n, 1, 'lembrete antigo cancelado, novo criado');
  await as('anon', null, () => db.query(`select cancel_booking($1)`, [token]));
  assert.equal((await one(`select status from appointments where manage_token_hash = _hash($1)`, [token])).status, 'cancelled');
  assert.equal((await one(`select count(*)::int n from notification_jobs where kind like 'reminder%' and status = 'pending'`)).n, 0);
  // horário volta a ficar livre
  const t = (await as('anon', null, () => db.query(`select to_char(start_at at time zone 'America/Sao_Paulo','HH24:MI') t from get_available_slots($1,$2,$3)`, [prof1, svc1, day]))).rows.map((r) => r.t);
  assert.ok(t.includes('15:00') && t.includes('10:00'));
  await assert.rejects(as('anon', null, () => db.query(`select cancel_booking($1)`, [token])), /locked/);
});

test('política: cancelamento fora do prazo é recusado', async () => {
  await db.query(`update shops set allow_client_cancel = false where id = $1`, [shop1]);
  const s = (await one(`select ($1::date + time '16:00') at time zone 'America/Sao_Paulo' as s`, [day])).s;
  const r = await as('anon', null, () => one(`select book_appointment($1, $2, $3, 'Carlos', '+5511900001111') r`, [prof1, svc1, s]));
  await assert.rejects(as('anon', null, () => db.query(`select cancel_booking($1)`, [r.r.token])), /policy/);
  await db.query(`update shops set allow_client_cancel = true where id = $1`, [shop1]);
});

test('faturamento: cancelado não conta; realizado, a receber e projetado separados', async () => {
  const c = (await one(`select id from clients where shop_id = $1 limit 1`, [shop1])).id;
  const ins = (h, status) => one(`insert into appointments (shop_id, professional_id, service_id, client_id, start_at, end_at, busy_until, status, price_cents, source)
     values ($1,$2,$3,$4, now() - interval '${h} hours', now() - interval '${h} hours' + interval '45 min', now(), $5, 5500, 'manual') returning id`, [shop1, prof1, svc1, c, status]);
  const a = await ins(30, 'completed'); const b = await ins(28, 'completed'); await ins(26, 'cancelled'); await ins(48, 'completed');
  await db.query(`insert into payments (shop_id, appointment_id, amount_cents, method) values ($1,$2,5500,'pix'), ($1,$3,5000,'dinheiro')`, [shop1, a.id, b.id]);
  const from = ymd(new Date(Date.now() - 4 * 86400000)), to = ymd(new Date(Date.now() + 30 * 86400000));
  const f = (await as('authenticated', U1, () => one(`select finance_summary($1, $2, $3) f`, [shop1, from, to]))).f;
  assert.equal(f.realized, 10500); assert.equal(f.receivable, 5500); assert.equal(f.completed, 3);
  assert.equal(f.avg_ticket, 5250); assert.equal(f.projected, 5500, 'só o agendamento das 16h ainda ativo');
  // outro barbeiro não consegue ver o faturamento
  const f2 = (await as('authenticated', U2, () => one(`select finance_summary($1, $2, $3) f`, [shop1, from, to]))).f;
  assert.equal(f2.realized, 0); assert.equal(f2.completed, 0);
});

test('disponibilidade versionada para Realtime público', async () => {
  const v = await as('anon', null, () => one(`select version from availability_versions where professional_id = $1`, [prof1]));
  assert.ok(Number(v.version) >= 5);
});

test('get_slots_range: vários dias numa chamada, com rótulo no fuso', async () => {
  const r = await as('anon', null, () => db.query(`select day::text, label from get_slots_range($1, $2, $3::date, 7)`, [prof1, svc1, day]));
  assert.ok(r.rows.length > 10);
  assert.equal(r.rows[0].day, day);
  const sameDay = await as('anon', null, () => db.query(`select count(*)::int n from get_available_slots($1, $2, $3)`, [prof1, svc1, day]));
  assert.equal(r.rows.filter((x) => x.day === day).length, sameDay.rows[0].n);
  await assert.rejects(as('anon', null, () => db.query(`select * from get_slots_range($1, $2, $3::date, 90)`, [prof1, svc1, day])), /invalid_range/);
});

test('LGPD: cliente anonimizado mantém o histórico', async () => {
  const c = (await one(`select id from clients where shop_id = $1 limit 1`, [shop1])).id;
  await as('authenticated', U1, () => db.query(`update clients set name = 'Cliente removido', phone = null, notes = null, anonymized = true where id = $1`, [c]));
  assert.equal((await one(`select phone from clients where id = $1`, [c])).phone, null);
  assert.ok((await one(`select count(*)::int n from appointments where client_id = $1`, [c])).n > 0);
});

test('exclusão de conta apaga a barbearia do dono e não toca a dos outros', async () => {
  await as('authenticated', U2, () => db.query(`select delete_my_account()`));
  assert.equal((await one(`select count(*)::int n from shops where id = $1`, [shop2])).n, 0);
  assert.equal((await one(`select count(*)::int n from auth.users where id = $1`, [U2])).n, 0);
  assert.equal((await one(`select count(*)::int n from shops where id = $1`, [shop1])).n, 1);
  await assert.rejects(as('anon', null, () => db.query(`select delete_my_account()`)), /permission denied/);
});

test('página pausada não mostra horários; reserva não renomeia cliente', async () => {
  const c0 = (await one(`select name, phone from clients where shop_id = $1 and phone is not null limit 1`, [shop1]));
  const s = (await one(`select start_at from get_available_slots($1, $2, $3) limit 1`, [prof1, svc1, day])).start_at;
  await as('anon', null, () => db.query(`select book_appointment($1, $2, $3, 'Nome Falso', $4)`, [prof1, svc1, s, c0.phone]));
  assert.equal((await one(`select name from clients where shop_id = $1 and phone = $2`, [shop1, c0.phone])).name, c0.name);
  await db.query(`update public_profiles set published = false where professional_id = $1`, [prof1]);
  const n = (await as('anon', null, () => one(`select count(*)::int n from get_slots_range($1, $2, $3::date, 7)`, [prof1, svc1, day]))).n;
  assert.equal(n, 0);
  await db.query(`update public_profiles set published = true where professional_id = $1`, [prof1]);
});
