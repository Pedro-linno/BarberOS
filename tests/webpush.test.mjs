// node --test tests/webpush.test.mjs — valida a criptografia do push contra a implementação de referência (http_ece).
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import ece from 'http_ece';
import { generateVapidKeys, encrypt, vapidHeader, sendPush, b64u } from '../supabase/functions/send-notifications/webpush.js';

function browserSub() {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return { ecdh, p256dh: b64u.enc(ecdh.getPublicKey()), auth: b64u.enc(auth), authB64: auth.toString('base64url') };
}

test('mensagem cifrada é decifrada corretamente pelo navegador (http_ece aes128gcm)', async () => {
  const sub = browserSub();
  const msg = JSON.stringify({ title: 'Novo agendamento', body: 'Lucas marcou Degradê para 10/12 às 09:00 — ação' });
  const body = await encrypt(msg, sub.p256dh, sub.auth);
  const out = ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: sub.ecdh, authSecret: sub.authB64 });
  assert.equal(out.toString('utf8'), msg);
});

test('VAPID: JWT ES256 válido para a origem do endpoint', async () => {
  const keys = await generateVapidKeys();
  assert.equal(b64u.dec(keys.publicKey).length, 65);
  const h = await vapidHeader('https://fcm.googleapis.com/fcm/send/abc', 'mailto:x@y.com', keys);
  const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(h); assert.ok(m);
  const claims = JSON.parse(Buffer.from(m[2], 'base64url').toString());
  assert.equal(claims.aud, 'https://fcm.googleapis.com'); assert.equal(claims.sub, 'mailto:x@y.com'); assert.ok(claims.exp > Date.now() / 1000);
  const pub = await crypto.webcrypto.subtle.importKey('raw', b64u.dec(m[4]), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const ok = await crypto.webcrypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, b64u.dec(m[3]), new TextEncoder().encode(`${m[1]}.${m[2]}`));
  assert.equal(ok, true);
});

test('sendPush: cabeçalhos corretos e inscrição expirada detectada', async () => {
  const keys = await generateVapidKeys(); const sub = browserSub(); let seen;
  globalThis.fetch = async (url, init) => { seen = { url, init }; return new Response('', { status: 410 }); };
  const r = await sendPush({ endpoint: 'https://push.example/x', p256dh: sub.p256dh, auth: sub.auth }, { title: 't' }, { keys, subject: 'mailto:a@b.c' });
  assert.equal(seen.init.headers['Content-Encoding'], 'aes128gcm'); assert.ok(seen.init.headers.Authorization.startsWith('vapid t='));
  assert.equal(r.gone, true); assert.equal(r.ok, false);
});
