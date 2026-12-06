import test from 'node:test';
import assert from 'node:assert/strict';
import { html, raw, markdown, excerpt, escapeHtml, timeAgo } from '../src/html.js';
import { slugify, hashPassword, verifyPassword, isEmail, RateLimiter } from '../src/security.js';
import { Router, parseCookies, serializeCookie } from '../src/http.js';
import { verifyStripeSignature, signStripePayload } from '../src/billing.js';
import { planFor, canUse } from '../src/plans.js';

test('html escapes interpolations but not nested templates or raw()', () => {
  const evil = '<script>alert(1)</script>';
  const out = String(html`<p>${evil}</p>${html`<b>${'&'}</b>`}${raw('<i>ok</i>')}${[html`<li>1</li>`, '<li>']}`);
  assert.equal(out, '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p><b>&amp;</b><i>ok</i><li>1</li>&lt;li&gt;');
  assert.equal(String(html`${null}${undefined}${false}${0}`), '0');
});

test('markdown renders a safe subset', () => {
  const out = markdown('# Title\nHello **bold** and *it* and `<code>`\n\n- one\n- [two](https://x.com/?a=1&b=2)\n\n[bad](javascript:alert(1)) <img src=x onerror=alert(1)>').value;
  assert.match(out, /<h3>Title<\/h3>/);
  assert.match(out, /<strong>bold<\/strong>/);
  assert.match(out, /<em>it<\/em>/);
  assert.match(out, /<code>&lt;code&gt;<\/code>/);
  assert.match(out, /<ul><li>one<\/li><li><a href="https:\/\/x.com\/\?a=1&amp;b=2"/);
  assert.doesNotMatch(out, /javascript:/);
  assert.doesNotMatch(out, /<img/);
  assert.match(out, /&lt;img/);
});

test('excerpt, escapeHtml and timeAgo', () => {
  assert.equal(excerpt('**Hello** world', 50), 'Hello world');
  assert.equal(excerpt('a'.repeat(300), 10).length, 10);
  assert.equal(escapeHtml(`"'<>&`), '&quot;&#39;&lt;&gt;&amp;');
  const now = Date.parse('2026-01-10T00:00:00Z');
  assert.equal(timeAgo('2026-01-09T23:59:30Z', now), 'just now');
  assert.equal(timeAgo('2026-01-09T22:00:00Z', now), '2 hours ago');
  assert.equal(timeAgo('2026-01-03T00:00:00Z', now), '1 week ago');
});

test('slugify and isEmail', () => {
  assert.equal(slugify('  Héllo, World!! '), 'hello-world');
  assert.equal(slugify('---'), '');
  assert.ok(isEmail('a@b.co'));
  assert.ok(!isEmail('nope'));
  assert.ok(!isEmail('a b@c.d'));
});

test('password hashing round-trips and rejects wrong passwords', async () => {
  const hash = await hashPassword('s3cret-pass');
  assert.match(hash, /^scrypt\$/);
  assert.equal(await verifyPassword('s3cret-pass', hash), true);
  assert.equal(await verifyPassword('wrong', hash), false);
  assert.equal(await verifyPassword('x', 'garbage'), false);
});

test('rate limiter allows up to the limit per window', () => {
  const rl = new RateLimiter({ limit: 2, windowMs: 1000 });
  assert.equal(rl.check('a', 0), true);
  assert.equal(rl.check('a', 10), true);
  assert.equal(rl.check('a', 20), false);
  assert.equal(rl.check('b', 20), true);
  assert.equal(rl.check('a', 1001), true);
});

test('router matches params and reports 405', () => {
  const r = new Router();
  r.get('/b/:ws/p/:id', () => {});
  const m = r.match('GET', '/b/acme/p/42');
  assert.deepEqual(m.params, { ws: 'acme', id: '42' });
  assert.ok(r.match('HEAD', '/b/acme/p/42').route);
  assert.equal(r.match('POST', '/b/acme/p/42').methodNotAllowed, true);
  assert.equal(r.match('GET', '/b/acme/p/42/x'), null);
});

test('cookies parse and serialize', () => {
  assert.deepEqual(parseCookies('a=1; b=hello%20world; bad'), { a: '1', b: 'hello world' });
  assert.equal(serializeCookie('x', 'y z', { maxAge: 10, secure: true, sameSite: 'None' }), 'x=y%20z; Path=/; Max-Age=10; HttpOnly; Secure; SameSite=None');
});

test('stripe signatures verify, and reject tampering or stale timestamps', () => {
  const payload = '{"id":"evt_1"}';
  const header = signStripePayload(payload, 'whsec_test', 1_700_000_000);
  assert.equal(verifyStripeSignature(payload, header, 'whsec_test', 300, 1_700_000_000_000), true);
  assert.equal(verifyStripeSignature(payload + ' ', header, 'whsec_test', 300, 1_700_000_000_000), false);
  assert.equal(verifyStripeSignature(payload, header, 'other', 300, 1_700_000_000_000), false);
  assert.equal(verifyStripeSignature(payload, header, 'whsec_test', 300, 1_700_000_999_000), false);
  assert.equal(verifyStripeSignature(payload, '', 'whsec_test'), false);
});

test('plans: every feature is unlocked, with no plan or env var required', () => {
  assert.equal(planFor({ plan: 'nonsense' }, {}).id, 'free');
  assert.equal(canUse({ plan: 'free' }, {}, 'api'), true);
  assert.equal(canUse({ plan: 'business' }, {}, 'api'), true);
  assert.equal(canUse({ plan: 'free' }, {}, 'csvExport'), true);
  assert.equal(canUse({ plan: 'free' }, {}, 'privateBoard'), true);
});
