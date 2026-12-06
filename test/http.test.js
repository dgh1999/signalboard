import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startApp, Client, signup } from './helpers.js';
import { signStripePayload } from '../src/billing.js';

const flashOf = (location) => new URL(location, 'http://x').searchParams.get('error') || '';

test('marketing pages, static assets, health and security headers', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const c = new Client(app.base);
  const home = await c.get('/');
  assert.equal(home.status, 200);
  assert.match(home.text, /Know what to build next/);
  assert.doesNotMatch(home.text, /See pricing|\$19|\$49|\$249/);
  assert.match(home.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(home.headers.get('x-frame-options'), 'DENY');
  const pricing = await c.get('/pricing');
  assert.equal(pricing.status, 303);
  assert.equal(pricing.location, '/');
  assert.equal((await c.get('/healthz')).json().ok, true);
  const widget = await c.get('/widget.js');
  assert.equal(widget.headers.get('access-control-allow-origin'), '*');
  assert.match(widget.text, /window\.Signalboard/);
  assert.equal((await c.get('/static/style.css')).status, 200);
  assert.equal((await c.get('/static/../package.json')).status, 404);
  assert.equal((await c.get('/does-not-exist')).status, 404);
  assert.equal((await c.request('DELETE', '/pricing')).status, 405);
});

test('signup, logout, login and redirect handling', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const { client, ws } = await signup(app);
  assert.equal(ws.slug, 'acme-app');
  const dash = await client.get('/app/acme-app');
  assert.equal(dash.status, 200);
  assert.match(dash.text, /Acme App/);

  // Logging out requires the session CSRF token.
  assert.equal((await client.post('/logout', {})).status, 403);
  const csrf = await client.csrf('/app/acme-app');
  assert.equal((await client.post('/logout', { _csrf: csrf })).status, 303);
  const after = await client.get('/app/acme-app');
  assert.equal(after.status, 302);
  assert.equal(after.location, '/login?next=%2Fapp%2Facme-app');

  const bad = await client.post('/login', { email: 'owner@example.com', password: 'wrong' });
  assert.equal(bad.status, 401);
  assert.match(bad.text, /incorrect/);
  const good = await client.post('/login', { email: 'owner@example.com', password: 'correct horse battery', next: '//evil.com' });
  assert.equal(good.location, '/app', 'open redirects are blocked');
  const good2 = await client.post('/login', { email: 'owner@example.com', password: 'correct horse battery', next: '/app/acme-app/boards' });
  assert.equal(good2.location, '/app/acme-app/boards');

  const dup = await new Client(app.base).post('/signup', { email: 'owner@example.com', name: 'X', password: 'password123', workspace: '' });
  assert.equal(dup.status, 409);
  assert.match(dup.text, /already exists/);
});

test('workspace isolation: other users cannot see or change a workspace', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const { ws } = await signup(app);
  const { client: mallory } = await signup(app, { email: 'mallory@example.com', name: 'Mallory', workspace: 'Mallory Co' });
  assert.equal((await mallory.get(`/app/${ws.slug}`)).status, 404);
  const csrf = await mallory.csrf('/app/mallory-co');
  assert.equal((await mallory.post(`/app/${ws.slug}/settings`, { _csrf: csrf, name: 'pwned' })).status, 404);
  assert.equal(app.store.getWorkspace(ws.id).name, 'Acme App');
});

test('public board: post, duplicate check, vote toggle, comment, kanban and changelog', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const { ws } = await signup(app);
  const visitor = new Client(app.base);
  const board = await visitor.get(`/b/${ws.slug}`);
  assert.equal(board.status, 200);
  assert.doesNotMatch(board.text, /Powered by Signalboard/);
  assert.ok(visitor.jar.has('sb_vid'), 'visitor cookie issued');
  const csrf = /name="_csrf" value="([^"]+)"/.exec(board.text)[1];

  // CSRF is enforced on public writes.
  assert.equal((await visitor.post(`/b/${ws.slug}/posts`, { title: 'Nope', email: 'x@example.com' })).status, 403);

  // Email is required to post.
  const missing = await visitor.post(`/b/${ws.slug}/posts`, { _csrf: csrf, title: 'Dark mode please' });
  assert.equal(missing.status, 422);
  assert.match(missing.text, /add your email/);
  assert.match(missing.text, /value="Dark mode please"/, 'form values are preserved');

  const created = await visitor.post(`/b/${ws.slug}/posts`, { _csrf: csrf, title: 'Dark mode please', body: 'My <eyes>', email: 'vee@example.com', name: 'Vee' });
  assert.equal(created.status, 303);
  const postUrl = created.location.split('?')[0];
  const postId = Number(postUrl.split('/').pop());
  const detail = await visitor.get(created.location);
  assert.match(detail.text, /Dark mode please/);
  assert.match(detail.text, /My &lt;eyes&gt;/, 'user content is escaped');
  assert.match(detail.text, /class="vote voted"/, 'author auto-voted');
  assert.match(detail.text, /Signed in as Vee/);

  const similar = await visitor.get(`/b/${ws.slug}/similar?q=${encodeURIComponent('dark mode')}`);
  assert.equal(similar.json().posts[0].id, postId);

  // A second, anonymous visitor votes via JSON (as the enhanced UI does).
  const anon = new Client(app.base);
  const anonCsrf = await anon.csrf(`/b/${ws.slug}`);
  const vote = await anon.post(`${postUrl}/vote`, { _csrf: anonCsrf }, { headers: { accept: 'application/json' } });
  assert.deepEqual(vote.json(), { voted: true, count: 2 });
  const unvote = await anon.post(`${postUrl}/vote`, { _csrf: anonCsrf }, { headers: { accept: 'application/json' } });
  assert.deepEqual(unvote.json(), { voted: false, count: 1 });
  // Without JS it redirects back.
  const formVote = await anon.post(`${postUrl}/vote`, { _csrf: anonCsrf });
  assert.equal(formVote.status, 303);
  assert.equal(app.store.getPost(ws.id, postId).vote_count, 2);

  // Anonymous comment needs an email; with one it works.
  const noEmail = await anon.post(`${postUrl}/comments`, { _csrf: anonCsrf, body: 'Yes!' });
  assert.match(flashOf(noEmail.location), /add your email/);
  await anon.post(`${postUrl}/comments`, { _csrf: anonCsrf, body: 'Yes!', email: 'anon@example.com' });
  assert.equal(app.store.listComments(postId).length, 1);

  // Kanban shows planned items only. The old /roadmap URL redirects.
  app.store.updatePostStatus(ws, app.store.getPost(ws.id, postId), 'planned');
  const redirected = await anon.get(`/b/${ws.slug}/roadmap`);
  assert.equal(redirected.status, 303);
  assert.equal(redirected.location, `/b/${ws.slug}/kanban`);
  const kanban = await anon.get(`/b/${ws.slug}/kanban`);
  assert.equal(kanban.status, 200);
  assert.match(kanban.text, />Kanban</);
  assert.match(kanban.text, /Planned[\s\S]*Dark mode please/);
  const embedRedirect = await anon.get(`/b/${ws.slug}/roadmap?embed=1`);
  assert.equal(embedRedirect.status, 303);
  assert.equal(embedRedirect.location, `/b/${ws.slug}/kanban?embed=1`);

  // Changelog and RSS.
  app.store.saveChangelog(ws.id, { title: 'Dark mode shipped', body: '**Finally**', publish: true });
  assert.match((await anon.get(`/b/${ws.slug}/changelog`)).text, /<strong>Finally<\/strong>/);
  const rss = await anon.get(`/b/${ws.slug}/changelog.rss`);
  assert.match(rss.headers.get('content-type'), /rss/);
  assert.match(rss.text, /<title>Dark mode shipped<\/title>/);

  // Search, sort and status filters.
  assert.match((await anon.get(`/b/${ws.slug}?q=dark&sort=new&status=planned`)).text, /Dark mode please/);
  assert.doesNotMatch((await anon.get(`/b/${ws.slug}?q=zzz`)).text, /Dark mode please/);
  assert.equal((await anon.get(`/b/nope`)).status, 404);
});

test('embed mode can be framed and keeps embed links', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const { ws } = await signup(app);
  const c = new Client(app.base);
  const res = await c.get(`/b/${ws.slug}?embed=1`);
  assert.match(res.headers.get('content-security-policy'), /frame-ancestors \*/);
  assert.equal(res.headers.get('x-frame-options'), null);
  assert.match(res.text, /body class="board embed"/);
  assert.match(res.text, /href="\/b\/acme-app\/kanban\?embed=1"/);
});

test('admin: manage posts, boards, changelog, settings and members', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const { client, ws, user } = await signup(app);
  const board = app.store.listBoards(ws.id)[0];
  const voter = app.store.voterByEmail(ws.id, 'fan@example.com', 'Fan');
  const post = app.store.createPost(ws, { board, voter, title: 'Zapier integration' });
  const dup = app.store.createPost(ws, { board, title: 'Zapier support' });
  const base = `/app/${ws.slug}`;
  const csrf = await client.csrf(base);

  // CSRF required for admin actions.
  assert.equal((await client.post(`${base}/posts/${post.id}/status`, { status: 'planned' })).status, 403);
  await client.post(`${base}/posts/${post.id}/status`, { _csrf: csrf, status: 'planned' });
  assert.equal(app.store.getPost(ws.id, post.id).status, 'planned');
  await client.post(`${base}/posts/${post.id}/pin`, { _csrf: csrf, pinned: '1' });
  assert.equal(app.store.getPost(ws.id, post.id).pinned, 1);
  await client.post(`${base}/posts/${post.id}/comments`, { _csrf: csrf, body: 'Coming next sprint' });
  assert.equal(app.store.listComments(post.id)[0].is_official, 1);
  await client.post(`${base}/posts/${post.id}/edit`, { _csrf: csrf, title: 'Zapier integration (beta)', body: 'x', board_id: String(board.id) });
  assert.equal(app.store.getPost(ws.id, post.id).title, 'Zapier integration (beta)');
  const merge = await client.post(`${base}/posts/${dup.id}/merge`, { _csrf: csrf, target_id: String(post.id) });
  assert.equal(merge.location.split('?')[0], `${base}/posts/${post.id}`);
  assert.equal(app.store.getPost(ws.id, dup.id).merged_into, post.id);
  const detail = await client.get(`${base}/posts/${post.id}`);
  assert.match(detail.text, /fan@example.com/);

  // Extra boards and CSV export are available without a paid plan.
  await client.post(`${base}/boards`, { _csrf: csrf, name: 'Bugs', description: 'Broken things' });
  assert.equal(app.store.listBoards(ws.id).length, 2);
  const csv = await client.get(`${base}/export.csv`);
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-disposition'), /acme-app-feedback\.csv/);
  assert.match(csv.text, /Zapier integration \(beta\)/);

  // Changelog CRUD.
  await client.post(`${base}/changelog`, { _csrf: csrf, title: 'Release 2.0', body: 'Hello', tag: 'new', publish: '1' });
  const entry = app.store.listChangelog(ws.id)[0];
  assert.equal(entry.title, 'Release 2.0');
  await client.post(`${base}/changelog/${entry.id}`, { _csrf: csrf, title: 'Release 2.0.1', body: 'Hello', tag: 'fixed' });
  assert.equal(app.store.getChangelog(ws.id, entry.id).published_at, null, 'unchecked publish box unpublishes');
  await client.post(`${base}/changelog/${entry.id}/delete`, { _csrf: csrf });
  assert.equal(app.store.listChangelog(ws.id, { publishedOnly: false }).length, 0);

  // Settings and private board.
  await client.post(`${base}/settings`, { _csrf: csrf, name: 'Acme', accent_color: '#ff0000' });
  const updated = app.store.getWorkspace(ws.id);
  assert.equal(updated.name, 'Acme');
  assert.equal(updated.accent_color, '#ff0000');
  assert.equal(updated.is_public, 0);
  assert.equal((await new Client(app.base).get(`/b/${ws.slug}`)).status, 403, 'private board hidden from strangers');
  assert.equal((await client.get(`/b/${ws.slug}`)).status, 200, 'members can see their private board');
  assert.equal((await new Client(app.base).get(`/b/${ws.slug}/changelog.rss`)).status, 404);

  // Members.
  await signup(app, { email: 'teammate@example.com', name: 'Teammate', workspace: '' });
  await client.post(`${base}/members`, { _csrf: csrf, email: 'teammate@example.com' });
  const teammate = app.store.findUserByEmail('teammate@example.com');
  assert.ok(app.store.membership(ws.id, teammate.id));
  const ownerRemoval = await client.post(`${base}/members/${user.id}/delete`, { _csrf: csrf });
  assert.match(flashOf(ownerRemoval.location), /owner cannot be removed/);

  // Delete post and board.
  await client.post(`${base}/posts/${post.id}/delete`, { _csrf: csrf });
  assert.equal(app.store.getPost(ws.id, post.id), undefined);
  const bugs = app.store.getBoard(ws.id, 'bugs');
  await client.post(`${base}/boards/${bugs.id}/delete`, { _csrf: csrf });
  assert.equal(app.store.listBoards(ws.id).length, 1);

  // Deleting a workspace requires typing its slug.
  const wrong = await client.post(`${base}/delete`, { _csrf: csrf, confirm: 'nope' });
  assert.match(flashOf(wrong.location), /Type the workspace URL/);
  await client.post(`${base}/delete`, { _csrf: csrf, confirm: ws.slug });
  assert.equal(app.store.getWorkspace(ws.id), undefined);
});

test('non-owner admins cannot manage members or billing', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const { ws } = await signup(app);
  const { client: admin } = await signup(app, { email: 'admin@example.com', name: 'Admin', workspace: '' });
  app.store.addMember(app.store.getWorkspace(ws.id), 'admin@example.com');
  const csrf = await admin.csrf(`/app/${ws.slug}/settings`);
  assert.equal((await admin.post(`/app/${ws.slug}/members`, { _csrf: csrf, email: 'x@example.com' })).status, 403);
  assert.equal((await admin.post(`/app/${ws.slug}/delete`, { _csrf: csrf, confirm: ws.slug })).status, 403);
  assert.ok(app.store.getWorkspace(ws.id));
});

test('API keys are shown once and the REST API works end to end', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const { client, ws } = await signup(app);
  const base = `/app/${ws.slug}`;
  let csrf = await client.csrf(`${base}/settings`);
  await client.post(`${base}/api-keys`, { _csrf: csrf, name: 'Zendesk' });
  const page = await client.get(`${base}/settings`);
  const key = /<code>(sb_[A-Za-z0-9_-]+)<\/code>/.exec(page.text)?.[1];
  assert.ok(key, 'key displayed after creation');
  assert.doesNotMatch((await client.get(`${base}/settings`)).text, new RegExp(key), 'key displayed only once');

  const api = new Client(app.base);
  const auth = { authorization: `Bearer ${key}` };
  assert.equal((await api.get('/api/v1/posts')).status, 401);
  assert.equal((await api.get('/api/v1/posts', { headers: { authorization: 'Bearer sb_nope' } })).json().error, 'Missing or invalid API key.');

  const created = await api.request('POST', '/api/v1/posts', { json: { title: 'From support', body: 'Customer asked', email: 'cust@example.com', name: 'Cust' }, headers: auth });
  assert.equal(created.status, 201);
  const p = created.json().post;
  assert.equal(p.votes, 1);
  assert.equal(p.board, 'feature-requests');
  assert.match(p.url, /\/b\/acme-app\/p\//);

  const v = await api.request('POST', `/api/v1/posts/${p.id}/votes`, { json: { email: 'other@example.com' }, headers: auth });
  assert.deepEqual(v.json(), { added: true, votes: 2 });
  const again = await api.request('POST', `/api/v1/posts/${p.id}/votes`, { json: { email: 'other@example.com' }, headers: auth });
  assert.equal(again.json().added, false);

  const patched = await api.request('PATCH', `/api/v1/posts/${p.id}`, { json: { status: 'in_progress', title: 'From support (edited)' }, headers: auth });
  assert.equal(patched.json().post.status, 'in_progress');
  assert.equal(patched.json().post.title, 'From support (edited)');
  assert.equal((await api.request('PATCH', `/api/v1/posts/${p.id}`, { json: { status: 'bad' }, headers: auth })).status, 422);
  assert.equal(app.store.pendingEmails().length, 2, 'both voters notified of status change');

  await api.request('POST', `/api/v1/posts/${p.id}/comments`, { json: { body: 'Synced from Zendesk', email: 'cust@example.com' }, headers: auth });
  const one = (await api.get(`/api/v1/posts/${p.id}`, { headers: auth })).json();
  assert.equal(one.comments.length, 1);

  const list = (await api.get('/api/v1/posts?status=in_progress', { headers: auth })).json();
  assert.equal(list.total, 1);
  assert.equal((await api.get('/api/v1/posts?status=nope', { headers: auth })).status, 422);
  assert.equal((await api.get('/api/v1/boards', { headers: auth })).json().boards[0].slug, 'feature-requests');

  const cl = await api.request('POST', '/api/v1/changelog', { json: { title: 'API release' }, headers: auth });
  assert.equal(cl.status, 201);
  assert.equal((await api.get('/api/v1/changelog', { headers: auth })).json().entries[0].title, 'API release');

  assert.equal((await api.request('DELETE', `/api/v1/posts/${p.id}`, { headers: auth })).json().deleted, true);
  assert.equal((await api.get(`/api/v1/posts/${p.id}`, { headers: auth })).status, 404);

  // Changing the stored plan name does not cut API access.
  app.store.setPlan(ws.id, 'free');
  assert.equal((await api.get('/api/v1/posts', { headers: auth })).status, 200);
  void csrf;
});

test('signed identification verifies users and unlocks private boards', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const { ws } = await signup(app);
  let workspace = app.store.updateWorkspace(app.store.getWorkspace(ws.id), { isPublic: false });
  const sig = crypto.createHmac('sha256', workspace.identify_secret).update('dana@customer.com').digest('hex');

  const forged = new Client(app.base);
  const bad = await forged.get(`/b/${ws.slug}?embed=1&email=dana@customer.com&sig=${'0'.repeat(64)}`);
  assert.equal(bad.status, 303);
  assert.equal(bad.location, `/b/${ws.slug}?embed=1`, 'identity params stripped');
  assert.equal((await forged.get(bad.location)).status, 403);

  const real = new Client(app.base);
  const ok = await real.get(`/b/${ws.slug}?embed=1&email=Dana@customer.com&name=Dana&sig=${sig}`);
  assert.equal(ok.status, 303);
  const page = await real.get(ok.location);
  assert.equal(page.status, 200);
  assert.match(page.text, /Signed in as Dana/);
  const voter = app.store.voterByEmail(ws.id, 'dana@customer.com');
  assert.equal(voter.verified, 1);
});

test('stripe checkout, portal and webhook', async (t) => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, body: new URLSearchParams(init.body) });
    const isPortal = url.includes('billing_portal');
    return new Response(JSON.stringify({ url: isPortal ? 'https://billing.stripe.com/p/session' : 'https://checkout.stripe.com/c/pay/cs_test' }), { status: 200 });
  };
  const app = await startApp(
    { stripe: { secretKey: 'sk_test', webhookSecret: 'whsec_test', prices: { pro: 'price_pro', business: 'price_biz' } } },
    { fetchImpl: fakeFetch },
  );
  t.after(app.close);
  const { client, ws } = await signup(app);
  const base = `/app/${ws.slug}`;
  const settings = await client.get(`${base}/settings`);
  assert.doesNotMatch(settings.text, /Upgrade to Pro|\$19|\$49/);
  const csrf = await client.csrf(`${base}/settings`);
  const checkout = await client.post(`${base}/billing/checkout`, { _csrf: csrf, plan: 'business' });
  assert.equal(checkout.location, 'https://checkout.stripe.com/c/pay/cs_test');
  assert.equal(calls[0].url, 'https://api.stripe.com/v1/checkout/sessions');
  assert.equal(calls[0].body.get('line_items[0][price]'), 'price_biz');
  assert.equal(calls[0].body.get('client_reference_id'), String(ws.id));
  assert.equal(calls[0].body.get('customer_email'), 'owner@example.com');

  const event = JSON.stringify({ type: 'checkout.session.completed', data: { object: { client_reference_id: String(ws.id), metadata: { plan: 'business' }, customer: 'cus_9', subscription: 'sub_9' } } });
  const hook = new Client(app.base);
  const rejected = await hook.request('POST', '/billing/webhook', { json: JSON.parse(event), headers: { 'stripe-signature': 't=1,v1=bad' } });
  assert.equal(rejected.status, 400);
  const res = await fetch(`${app.base}/billing/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': signStripePayload(event, 'whsec_test') },
    body: event,
  });
  assert.equal(res.status, 200);
  assert.equal(app.store.getWorkspace(ws.id).plan, 'business');

  const portal = await client.post(`${base}/billing/portal`, { _csrf: csrf });
  assert.equal(portal.location, 'https://billing.stripe.com/p/session');
  assert.equal(calls[1].body.get('customer'), 'cus_9');
});

test('signups can be closed after the first account, and every feature is unlocked', async (t) => {
  const app = await startApp({ allowSignup: false });
  t.after(app.close);
  const first = await signup(app); // first account is always allowed
  assert.equal((await first.client.post(`/app/${first.ws.slug}/boards`, { _csrf: await first.client.csrf(`/app/${first.ws.slug}/boards`), name: 'Bugs' })).status, 303);
  assert.equal(app.store.listBoards(first.ws.id).length, 2);
  const blocked = await new Client(app.base).post('/signup', { email: 'b@example.com', name: 'B', password: 'password123' });
  assert.equal(blocked.status, 403);
  assert.match((await first.client.get(`/app/${first.ws.slug}/settings`)).text, /API keys/);
  assert.doesNotMatch((await first.client.get(`/app/${first.ws.slug}/settings`)).text, /Upgrade to|\$19|\$49/);
});

test('rate limiting kicks in on repeated login attempts', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const c = new Client(app.base);
  let last;
  for (let i = 0; i < 11; i += 1) last = await c.post('/login', { email: 'x@example.com', password: 'nope' });
  assert.equal(last.status, 429);
});

test('password reset flow over HTTP', async (t) => {
  const app = await startApp();
  t.after(app.close);
  await signup(app);
  const c = new Client(app.base);
  const res = await c.post('/forgot', { email: 'owner@example.com' });
  assert.match(res.text, /reset link is on its way/);
  const mail = app.store.pendingEmails()[0];
  const token = /\/reset\/([A-Za-z0-9_-]+)/.exec(mail.html)[1];
  const done = await c.post(`/reset/${token}`, { password: 'another-password' });
  assert.equal(done.status, 303);
  assert.ok(c.jar.has('sb_session'));
  assert.ok(await app.store.authenticate('owner@example.com', 'another-password'));
  const reused = await c.post(`/reset/${token}`, { password: 'another-password' });
  assert.equal(reused.status, 400);
});
