import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db.js';
import { loadConfig } from '../src/config.js';
import { Store } from '../src/store.js';
import { flushOutbox } from '../src/mailer.js';
import { handleStripeEvent } from '../src/billing.js';

async function setup(configOverrides = {}) {
  const db = openDatabase(':memory:');
  const config = loadConfig({ appSecret: 'x', baseUrl: 'https://fb.example.com', ...configOverrides });
  const store = new Store(db, config);
  const user = await store.createUser({ email: 'Owner@Example.com', name: 'Owner', password: 'password123' });
  const ws = store.createWorkspace({ name: 'Acme', ownerId: user.id });
  const board = store.listBoards(ws.id)[0];
  return { db, config, store, user, ws, board };
}

test('users: email is normalised, duplicates and weak passwords rejected, login works', async () => {
  const { store } = await setup();
  assert.ok(store.findUserByEmail('owner@example.com'));
  await assert.rejects(store.createUser({ email: 'owner@example.com', name: 'X', password: 'password123' }), /already exists/);
  await assert.rejects(store.createUser({ email: 'new@example.com', name: 'X', password: 'short' }), /at least 8/);
  assert.ok(await store.authenticate('OWNER@example.com', 'password123'));
  assert.equal(await store.authenticate('owner@example.com', 'nope'), null);
  assert.equal(await store.authenticate('ghost@example.com', 'password123'), null);
});

test('sessions and password reset', async () => {
  const { store, user } = await setup();
  const { token } = store.createSession(user.id);
  assert.equal(store.getSession(token).user.id, user.id);
  const resetToken = store.createPasswordReset('owner@example.com');
  assert.ok(resetToken);
  assert.equal(store.pendingEmails().length, 1);
  await store.consumePasswordReset(resetToken, 'brand-new-pass');
  assert.equal(store.getSession(token), null, 'reset logs out existing sessions');
  assert.ok(await store.authenticate('owner@example.com', 'brand-new-pass'));
  await assert.rejects(store.consumePasswordReset(resetToken, 'again-again'), /invalid or has expired/);
  assert.equal(store.createPasswordReset('ghost@example.com'), null);
});

test('workspaces: slug rules and default board', async () => {
  const { store, user, ws } = await setup();
  assert.equal(ws.slug, 'acme');
  assert.equal(store.listBoards(ws.id).length, 1);
  assert.throws(() => store.createWorkspace({ name: 'Acme', ownerId: user.id }), /taken/);
  assert.throws(() => store.createWorkspace({ name: 'API', ownerId: user.id }), /reserved/);
  assert.throws(() => store.createWorkspace({ name: 'ab', ownerId: user.id }), /at least 3/);
});

test('plan limits: boards, admins and private boards', async () => {
  const { store, ws } = await setup();
  assert.throws(() => store.createBoard(ws, { name: 'Bugs' }), /Upgrade/);
  assert.throws(() => store.updateWorkspace(ws, { isPublic: false }), /Pro/);
  await store.createUser({ email: 'a@example.com', name: 'A', password: 'password123' });
  assert.throws(() => store.addMember(ws, 'a@example.com'), /allows 1 admin/);
  const pro = store.setPlan(ws.id, 'pro');
  const bugs = store.createBoard(pro, { name: 'Bugs' });
  assert.equal(bugs.slug, 'bugs');
  assert.equal(store.createBoard(pro, { name: 'Bugs' }).slug, 'bugs-2');
  store.addMember(pro, 'a@example.com');
  assert.equal(store.listMembers(ws.id).length, 2);
  assert.equal(store.updateWorkspace(pro, { isPublic: false }).is_public, 0);
  assert.equal(store.setPlan(ws.id, 'free').is_public, 1, 'downgrade re-publishes the board');
});

test('posts: author auto-votes, toggle vote, listing sorts and search', async () => {
  const { store, ws, board } = await setup();
  const alice = store.voterByEmail(ws.id, 'alice@example.com', 'Alice');
  const bob = store.getOrCreateVisitor(ws.id, 'tok-bob');
  const p1 = store.createPost(ws, { board, voter: alice, title: 'Dark mode', body: 'Please add a dark theme' });
  const p2 = store.createPost(ws, { board, voter: alice, title: 'Slack integration' });
  assert.equal(p1.vote_count, 1);
  assert.deepEqual(store.toggleVote(p2, bob), { voted: true, count: 2 });
  assert.deepEqual(store.toggleVote(p2, bob), { voted: false, count: 1 });
  store.toggleVote(p2, bob);
  const top = store.listPosts({ workspaceId: ws.id, sort: 'top', voterId: bob.id });
  assert.equal(top.posts[0].id, p2.id);
  assert.equal(top.posts[0].voted, true);
  assert.equal(top.posts[1].voted, false);
  assert.equal(store.listPosts({ workspaceId: ws.id, q: 'dark' }).total, 1);
  assert.equal(store.listPosts({ workspaceId: ws.id, q: '100%' }).total, 0, 'LIKE wildcards are escaped');
  assert.equal(store.listPosts({ workspaceId: ws.id, sort: 'trending' }).posts.length, 2);
  store.setPinned(p1, true);
  assert.equal(store.listPosts({ workspaceId: ws.id, sort: 'top' }).posts[0].id, p1.id, 'pinned first');
  assert.throws(() => store.createPost(ws, { board, voter: alice, title: 'x' }), /at least 3/);
});

test('similar posts find likely duplicates', async () => {
  const { store, ws, board } = await setup();
  store.createPost(ws, { board, title: 'Dark mode for the dashboard' });
  store.createPost(ws, { board, title: 'Export to CSV' });
  const sim = store.similarPosts(ws.id, 'please add dark mode');
  assert.equal(sim.length, 1);
  assert.match(sim[0].title, /Dark mode/);
  assert.deepEqual(store.similarPosts(ws.id, 'a an the'), []);
});

test('identifying an anonymous voter folds votes into an existing email voter', async () => {
  const { store, ws, board } = await setup();
  const known = store.voterByEmail(ws.id, 'carol@example.com', 'Carol');
  const p1 = store.createPost(ws, { board, voter: known, title: 'Feature one' });
  const p2 = store.createPost(ws, { board, title: 'Feature two' });
  const anon = store.getOrCreateVisitor(ws.id, 'browser-token');
  store.toggleVote(p1, anon);
  store.toggleVote(p2, anon);
  assert.equal(store.getPost(ws.id, p1.id).vote_count, 2);
  const merged = store.identifyVoter(ws.id, anon, { email: 'CAROL@example.com', name: '' });
  assert.equal(merged.id, known.id);
  assert.equal(merged.visitor_token, 'browser-token', 'browser now maps to the known voter');
  assert.equal(store.getPost(ws.id, p1.id).vote_count, 1, 'duplicate vote collapsed');
  assert.equal(store.getPost(ws.id, p2.id).vote_count, 1, 'anonymous vote carried over');
  assert.equal(store.getVoter(anon.id), undefined);
});

test('merging posts combines votes without double counting', async () => {
  const { store, ws, board } = await setup();
  const a = store.voterByEmail(ws.id, 'a@example.com');
  const b = store.voterByEmail(ws.id, 'b@example.com');
  const c = store.voterByEmail(ws.id, 'c@example.com');
  const target = store.createPost(ws, { board, voter: a, title: 'Dark mode' });
  store.addVote(target.id, b.id);
  const dup = store.createPost(ws, { board, voter: b, title: 'Night theme', body: 'Eyes hurt' });
  store.addVote(dup.id, c.id);
  const result = store.mergePost(ws.id, dup.id, target.id);
  assert.equal(result.vote_count, 3);
  assert.equal(store.getPost(ws.id, dup.id).merged_into, target.id);
  assert.equal(store.listPosts({ workspaceId: ws.id }).total, 1, 'merged posts hidden from lists');
  assert.match(store.listComments(target.id)[0].body, /Night theme/);
  assert.throws(() => store.mergePost(ws.id, target.id, target.id), /itself/);
  assert.throws(() => store.mergePost(ws.id, target.id, dup.id), /itself merged/);
  assert.throws(() => store.toggleVote(store.getPost(ws.id, dup.id), a), /merged/);
});

test('status change emails voters on paid plans only, and the outbox delivers', async () => {
  const { store, ws, board } = await setup();
  const v = store.voterByEmail(ws.id, 'fan@example.com', 'Fan');
  const anon = store.getOrCreateVisitor(ws.id, 'anon');
  let post = store.createPost(ws, { board, voter: v, title: 'Webhooks' });
  store.addVote(post.id, anon.id);
  post = store.updatePostStatus(ws, post, 'planned');
  assert.equal(post.status, 'planned');
  assert.equal(store.pendingEmails().length, 0, 'free plan does not notify');
  const pro = store.setPlan(ws.id, 'pro');
  store.updatePostStatus(pro, post, 'done');
  const pending = store.pendingEmails();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].to_email, 'fan@example.com');
  assert.match(pending[0].subject, /Shipped/);
  assert.match(pending[0].html, /https:\/\/fb\.example\.com\/b\/acme\/p\//);
  assert.throws(() => store.updatePostStatus(pro, post, 'bogus'), /Unknown status/);

  const sent = [];
  let fail = true;
  const flaky = async (m) => {
    if (fail) {
      fail = false;
      throw new Error('boom');
    }
    sent.push(m);
  };
  assert.equal(await flushOutbox(store, flaky), 0);
  assert.equal(await flushOutbox(store, flaky), 1, 'retried after failure');
  assert.equal(sent[0].to, 'fan@example.com');
  assert.equal(store.pendingEmails().length, 0);
});

test('comments, changelog and CSV export', async () => {
  const { store, ws, board, user } = await setup();
  const v = store.voterByEmail(ws.id, 'v@example.com', 'Vee');
  const post = store.createPost(ws, { board, voter: v, title: '=HYPERLINK("x")', body: 'line1\nline2, "quoted"' });
  store.addComment(post, { voter: v, body: 'Me too' });
  store.addComment(post, { user, body: 'On it', official: true });
  const comments = store.listComments(post.id);
  assert.equal(comments.length, 2);
  assert.equal(comments[1].is_official, 1);
  assert.equal(store.getPost(ws.id, post.id).comment_count, 2);
  assert.throws(() => store.addComment(post, { voter: v, body: '  ' }), /empty/);

  const draft = store.saveChangelog(ws.id, { title: 'v1.1', body: 'New stuff', tag: 'improved', publish: false });
  assert.equal(draft.published_at, null);
  assert.equal(store.listChangelog(ws.id).length, 0);
  const pub = store.saveChangelog(ws.id, { id: draft.id, title: 'v1.1', body: 'New stuff', tag: 'weird', publish: true });
  assert.ok(pub.published_at);
  assert.equal(pub.tag, 'new');
  assert.equal(store.listChangelog(ws.id).length, 1);

  const csv = store.exportCsv(ws.id);
  const lines = csv.trim().split('\r\n');
  assert.equal(lines[0], 'id,board,title,body,status,votes,comments,author_email,created_at');
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/, 'formula neutralised and quotes escaped');
  assert.match(csv, /"line1\nline2, ""quoted"""/);
});

test('API keys require Business and authenticate by hash', async () => {
  const { store, ws } = await setup();
  assert.throws(() => store.createApiKey(ws, 'k'), /Business/);
  const biz = store.setPlan(ws.id, 'business');
  const key = store.createApiKey(biz, 'Zendesk');
  assert.match(key, /^sb_/);
  assert.equal(store.workspaceForApiKey(key).id, ws.id);
  assert.equal(store.workspaceForApiKey('sb_wrong'), null);
  const [listed] = store.listApiKeys(ws.id);
  assert.equal(listed.prefix, key.slice(0, 10));
  assert.ok(listed.last_used_at);
  store.revokeApiKey(ws.id, listed.id);
  assert.equal(store.workspaceForApiKey(key), null);
});

test('stripe events upgrade, update and cancel plans', async () => {
  const { store, ws } = await setup();
  assert.equal(handleStripeEvent(store, { type: 'checkout.session.completed', data: { object: { client_reference_id: String(ws.id), metadata: { plan: 'business' }, customer: 'cus_1', subscription: 'sub_1' } } }), `upgraded:${ws.id}:business`);
  assert.equal(store.getWorkspace(ws.id).plan, 'business');
  assert.equal(store.getWorkspace(ws.id).stripe_customer_id, 'cus_1');
  handleStripeEvent(store, { type: 'customer.subscription.updated', data: { object: { id: 'sub_1', customer: 'cus_1', status: 'active', metadata: { plan: 'pro' } } } });
  assert.equal(store.getWorkspace(ws.id).plan, 'pro');
  handleStripeEvent(store, { type: 'customer.subscription.updated', data: { object: { id: 'sub_1', customer: 'cus_1', status: 'unpaid', metadata: { plan: 'pro' } } } });
  assert.equal(store.getWorkspace(ws.id).plan, 'free');
  store.setPlan(ws.id, 'pro');
  handleStripeEvent(store, { type: 'customer.subscription.deleted', data: { object: { id: 'sub_1', customer: 'cus_1' } } });
  assert.equal(store.getWorkspace(ws.id).plan, 'free');
  assert.equal(handleStripeEvent(store, { type: 'checkout.session.completed', data: { object: { client_reference_id: '999', metadata: { plan: 'pro' } } } }), 'ignored');
  assert.equal(handleStripeEvent(store, { type: 'invoice.paid', data: { object: {} } }), 'ignored');
});

test('stats count engagement', async () => {
  const { store, ws, board } = await setup();
  const v = store.voterByEmail(ws.id, 'v@example.com');
  const p = store.createPost(ws, { board, voter: v, title: 'Something' });
  store.addVote(p.id, store.getOrCreateVisitor(ws.id, 't').id);
  store.getOrCreateVisitor(ws.id, 'lurker');
  const s = store.stats(ws.id);
  assert.equal(s.posts, 1);
  assert.equal(s.votes, 2);
  assert.equal(s.voters, 2, 'lurkers who never acted are not counted');
  assert.equal(s.byStatus.open, 1);
});
