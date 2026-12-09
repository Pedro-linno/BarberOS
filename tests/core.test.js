// node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../core.js');

const TZ = 'America/Sao_Paulo';
const week = (start = '09:00', end = '18:00', breaks = [{ start: '12:00', end: '13:00' }]) =>
  Array.from({ length: 7 }, (_, i) => ({ enabled: i !== 0, start, end, breaks }));
const schedule = (extra = {}) => ({ tz: TZ, hours: week(), exceptions: [], stepMin: 15, bufferMin: 0, minAdvanceMin: 0, ...extra });
const NOW = new Date('2026-12-01T03:00:00Z'); // 01/12 00:00 em SP
const DAY = '2026-12-09'; // quarta

test('fuso: 14:30 em São Paulo vira 17:30 UTC', () => {
  assert.equal(C.zonedToUtc(DAY, '14:30', TZ).toISOString(), '2026-12-09T17:30:00.000Z');
  assert.equal(C.hmOf('2026-12-09T17:30:00Z', TZ), '14:30');
  assert.equal(C.ymdOf('2026-12-10T02:30:00Z', TZ), '2026-12-09');
});

test('slots respeitam duração, intervalo de almoço e fim do expediente', () => {
  const s = C.availableSlots({ ymd: DAY, durationMin: 45, schedule: schedule(), professionalId: 'p1', now: NOW });
  const labels = s.map((x) => x.label);
  assert.equal(labels[0], '09:00');
  assert.ok(labels.includes('11:15'));
  assert.ok(!labels.includes('11:30'), '11:30 + 45min invadiria o almoço');
  assert.ok(labels.includes('13:00'));
  assert.equal(labels.at(-1), '17:15');
});

test('domingo de folga e feriado não têm horários; exceção custom aplica horário especial', () => {
  assert.equal(C.availableSlots({ ymd: '2026-12-13', durationMin: 30, schedule: schedule(), professionalId: 'p1', now: NOW }).length, 0);
  const sc = schedule({ exceptions: [{ date: '2026-12-25', type: 'closed' }, { date: '2026-12-24', type: 'custom', start: '08:00', end: '11:00' }] });
  assert.equal(C.availableSlots({ ymd: '2026-12-25', durationMin: 30, schedule: sc, professionalId: 'p1', now: NOW }).length, 0);
  const eve = C.availableSlots({ ymd: '2026-12-24', durationMin: 30, schedule: sc, professionalId: 'p1', now: NOW });
  assert.equal(eve[0].label, '08:00'); assert.equal(eve.at(-1).label, '10:30');
});

test('conflito: agendamento existente remove slots sobrepostos, cancelado libera', () => {
  const appt = { id: 'a1', professional_id: 'p1', status: 'confirmed', start_at: C.zonedToUtc(DAY, '10:00', TZ).toISOString(), end_at: C.zonedToUtc(DAY, '10:45', TZ).toISOString() };
  let l = C.availableSlots({ ymd: DAY, durationMin: 30, schedule: schedule(), appointments: [appt], professionalId: 'p1', now: NOW }).map((x) => x.label);
  assert.ok(l.includes('09:30')); assert.ok(!l.includes('09:45')); assert.ok(!l.includes('10:30')); assert.ok(l.includes('10:45'));
  // outro profissional não é afetado
  l = C.availableSlots({ ymd: DAY, durationMin: 30, schedule: schedule(), appointments: [appt], professionalId: 'p2', now: NOW }).map((x) => x.label);
  assert.ok(l.includes('10:00'));
  l = C.availableSlots({ ymd: DAY, durationMin: 30, schedule: schedule(), appointments: [{ ...appt, status: 'cancelled' }], professionalId: 'p1', now: NOW }).map((x) => x.label);
  assert.ok(l.includes('10:00'));
});

test('intervalo entre atendimentos e antecedência mínima', () => {
  const appt = { id: 'a1', professional_id: 'p1', status: 'pending', start_at: C.zonedToUtc(DAY, '10:00', TZ).toISOString(), end_at: C.zonedToUtc(DAY, '10:30', TZ).toISOString() };
  const l = C.availableSlots({ ymd: DAY, durationMin: 30, schedule: schedule({ bufferMin: 15 }), appointments: [appt], professionalId: 'p1', now: NOW }).map((x) => x.label);
  assert.ok(!l.includes('09:30') && !l.includes('10:30')); assert.ok(l.includes('09:15') && l.includes('10:45'));
  const now = C.zonedToUtc(DAY, '14:05', TZ);
  const s = C.availableSlots({ ymd: DAY, durationMin: 30, schedule: schedule({ minAdvanceMin: 60 }), professionalId: 'p1', now });
  assert.equal(s[0].label, '15:15');
});

test('bloqueio de horário do profissional', () => {
  const blocks = [{ professional_id: 'p1', start_at: C.zonedToUtc(DAY, '15:00', TZ).toISOString(), end_at: C.zonedToUtc(DAY, '16:00', TZ).toISOString() }];
  const l = C.availableSlots({ ymd: DAY, durationMin: 30, schedule: schedule(), blocks, professionalId: 'p1', now: NOW }).map((x) => x.label);
  assert.ok(!l.includes('15:00') && !l.includes('14:45') && !l.includes('15:30')); assert.ok(l.includes('16:00'));
});

test('validateBooking recusa horário já ocupado (segunda reserva concorrente)', () => {
  const db = {
    professionals: [{ id: 'p1', shop_id: 's1', schedule: schedule() }],
    services: [{ id: 'v1', shop_id: 's1', active: true, duration_min: 30, price_cents: 4500 }],
    appointments: [], blocks: []
  };
  const start = C.zonedToUtc(DAY, '10:00', TZ).toISOString();
  const r1 = C.validateBooking(db, { professional_id: 'p1', service_id: 'v1', start_at: start }, NOW);
  assert.equal(r1.ok, true);
  db.appointments.push({ id: 'x', professional_id: 'p1', status: 'pending', start_at: r1.start_at, end_at: r1.end_at });
  const r2 = C.validateBooking(db, { professional_id: 'p1', service_id: 'v1', start_at: start }, NOW);
  assert.equal(r2.ok, false); assert.equal(r2.error, 'conflict');
  // horário fora da grade também é recusado
  assert.equal(C.validateBooking(db, { professional_id: 'p1', service_id: 'v1', start_at: C.zonedToUtc(DAY, '10:07', TZ).toISOString() }, NOW).ok, false);
  // serviço de outra barbearia é recusado
  db.services.push({ id: 'v2', shop_id: 's2', active: true, duration_min: 30 });
  assert.equal(C.validateBooking(db, { professional_id: 'p1', service_id: 'v2', start_at: start }, NOW).ok, false);
});

test('reagendar ignora o próprio agendamento', () => {
  const start = C.zonedToUtc(DAY, '10:00', TZ).toISOString();
  const db = {
    professionals: [{ id: 'p1', shop_id: 's1', schedule: schedule() }],
    services: [{ id: 'v1', shop_id: 's1', active: true, duration_min: 60 }],
    appointments: [{ id: 'a1', professional_id: 'p1', status: 'confirmed', start_at: start, end_at: C.zonedToUtc(DAY, '11:00', TZ).toISOString() }], blocks: []
  };
  const at = C.zonedToUtc(DAY, '10:30', TZ).toISOString();
  assert.equal(C.validateBooking(db, { professional_id: 'p1', service_id: 'v1', start_at: at }, NOW).ok, false);
  assert.equal(C.validateBooking(db, { professional_id: 'p1', service_id: 'v1', start_at: at, ignore_id: 'a1' }, NOW).ok, true);
});

test('cancelamento: respeita antecedência, status e política desativada', () => {
  const appt = { status: 'confirmed', start_at: '2026-12-09T17:00:00Z' };
  const pol = { cancelMinHours: 3, rescheduleMinHours: 6, allowCancel: true, allowReschedule: true };
  assert.equal(C.clientCanChange(appt, pol, 'cancel', new Date('2026-12-09T13:00:00Z')).ok, true);
  assert.equal(C.clientCanChange(appt, pol, 'cancel', new Date('2026-12-09T14:30:00Z')).ok, false);
  assert.equal(C.clientCanChange(appt, pol, 'reschedule', new Date('2026-12-09T12:00:00Z')).ok, false);
  assert.equal(C.clientCanChange({ ...appt, status: 'cancelled' }, pol, 'cancel', new Date('2026-12-01T00:00:00Z')).ok, false);
  assert.equal(C.clientCanChange(appt, { ...pol, allowCancel: false }, 'cancel', new Date('2026-12-01T00:00:00Z')).ok, false);
});

test('faturamento: cancelados nunca contam, realizado ≠ projetado, ticket médio', () => {
  const mk = (id, ymd, hm, status, price, svc = 'v1') => ({ id, service_id: svc, professional_id: 'p1', status, price_cents: price, start_at: C.zonedToUtc(ymd, hm, TZ).toISOString() });
  const appointments = [
    mk('a', '2026-12-08', '10:00', 'completed', 4500),
    mk('b', '2026-12-08', '11:00', 'completed', 7500, 'v2'),
    mk('c', '2026-12-08', '12:00', 'cancelled', 9900),
    mk('d', '2026-12-09', '16:00', 'confirmed', 4500),
    mk('e', '2026-12-09', '09:00', 'completed', 4000), // concluído sem pagamento -> a receber
    mk('f', '2026-12-09', '17:00', 'cancelled', 5500),
    mk('g', '2026-12-08', '15:00', 'no_show', 4500)
  ];
  const payments = [
    { appointment_id: 'a', amount_cents: 4500, method: 'pix', paid_at: C.zonedToUtc('2026-12-08', '10:40', TZ).toISOString() },
    { appointment_id: 'b', amount_cents: 7000, method: 'dinheiro', paid_at: C.zonedToUtc('2026-12-08', '12:00', TZ).toISOString() },
    { appointment_id: 'c', amount_cents: 9900, method: 'pix', voided: true, paid_at: C.zonedToUtc('2026-12-08', '12:30', TZ).toISOString() }
  ];
  const f = C.finance({ appointments, payments, services: [{ id: 'v1', name: 'Corte' }, { id: 'v2', name: 'Combo' }], from: '2026-12-08', to: '2026-12-09', tz: TZ, now: C.zonedToUtc('2026-12-09', '12:00', TZ) });
  assert.equal(f.realized, 11500);
  assert.equal(f.projected, 4500);
  assert.equal(f.receivable, 4000);
  assert.equal(f.completed, 3);
  assert.equal(f.avgTicket, 5750);
  assert.equal(f.byMethod.pix, 4500); assert.equal(f.byMethod.dinheiro, 7000);
  assert.equal(f.series.find((d) => d.date === '2026-12-08').realized, 11500);
  assert.equal(f.topServices[0].name, 'Corte');
  // filtro por serviço
  assert.equal(C.finance({ appointments, payments, services: [], from: '2026-12-08', to: '2026-12-09', tz: TZ, now: NOW, serviceId: 'v2' }).realized, 7000);
});

test('isolamento: usuário só enxerga dados das barbearias em que é membro', () => {
  const db = {
    members: [{ user_id: 'u1', shop_id: 's1' }, { user_id: 'u2', shop_id: 's2' }],
    appointments: [{ id: 1, shop_id: 's1' }, { id: 2, shop_id: 's2' }],
    clients: [{ id: 'c1', shop_id: 's2' }]
  };
  assert.deepEqual(C.scoped(db, 'u1', 'appointments').map((r) => r.id), [1]);
  assert.equal(C.scoped(db, 'u1', 'clients').length, 0);
  assert.equal(C.canWrite(db, 'u1', 's2'), false);
  assert.equal(C.canWrite(db, 'u3', 's1'), false);
});

test('lembretes: chave anti-duplicidade e reagendamento gera novos jobs', () => {
  const a = { id: 'a1', start_at: '2026-12-10T15:00:00Z' };
  const q = C.enqueue([], C.reminderJobs(a));
  C.enqueue(q, C.reminderJobs(a));
  assert.equal(q.length, 3);
  C.enqueue(q, C.reminderJobs({ ...a, start_at: '2026-12-11T15:00:00Z' }));
  assert.equal(q.length, 6);
  assert.equal(q[0].run_at, '2026-12-09T15:00:00.000Z');
});

test('telefone, moeda e slug', () => {
  assert.equal(C.normalizePhoneBR('(11) 98765-4321'), '+5511987654321');
  assert.equal(C.normalizePhoneBR('+55 11 98765-4321'), '+5511987654321');
  assert.equal(C.normalizePhoneBR('1198765'), null);
  assert.equal(C.formatPhoneBR('+5511987654321'), '(11) 98765-4321');
  assert.equal(C.fmtBRL(264000), 'R$ 2.640,00');
  assert.equal(C.parseBRL('R$ 45,90'), 4590);
  assert.equal(C.parseBRL('40.00'), 4000);
  assert.equal(C.parseBRL('40'), 4000);
  assert.equal(C.parseBRL('1.234,50'), 123450);
  assert.equal(C.parseBRL('1.234'), 123400);
  assert.equal(C.slugify('João Cortes & Barba'), 'joao-cortes-barba');
  assert.equal(C.slugError('joao-cortes'), null);
  assert.ok(C.slugError('admin')); assert.ok(C.slugError('a')); assert.ok(C.slugError('joao', ['joao']));
});

test('faturamento: recebimento conta no dia em que o dinheiro entrou (bug do "receber" que não aparecia)', () => {
  const mk = (id, ymd, hm, status, price) => ({ id, service_id: 'v1', professional_id: 'p1', status, price_cents: price, start_at: C.zonedToUtc(ymd, hm, TZ).toISOString() });
  const today = '2026-12-09', nowT = C.zonedToUtc(today, '17:00', TZ);
  // atendimento de amanhã pago adiantado hoje, e um de ontem recebido só hoje
  const appointments = [mk('fut', '2026-12-10', '10:00', 'completed', 5000), mk('old', '2026-12-08', '15:00', 'completed', 4000), mk('can', today, '09:00', 'cancelled', 3000)];
  const payments = [
    { appointment_id: 'fut', amount_cents: 5000, method: 'pix', paid_at: C.zonedToUtc(today, '16:00', TZ).toISOString() },
    { appointment_id: 'old', amount_cents: 4000, method: 'dinheiro', paid_at: C.zonedToUtc(today, '16:30', TZ).toISOString() },
    { appointment_id: 'can', amount_cents: 3000, method: 'pix', paid_at: C.zonedToUtc(today, '09:00', TZ).toISOString() }
  ];
  const f = C.finance({ appointments, payments, services: [], from: today, to: today, tz: TZ, now: nowT });
  assert.equal(f.realized, 9000, 'entra hoje, cancelado não conta');
  assert.equal(f.paidCount, 2); assert.equal(f.avgTicket, 4500);
  assert.equal(f.series[0].realized, 9000);
  const y = C.finance({ appointments, payments, services: [], from: '2026-12-08', to: '2026-12-08', tz: TZ, now: nowT });
  assert.equal(y.realized, 0); assert.equal(y.receivable, 0, 'já foi pago, não fica a receber');
});
