// Creates a demo account and a realistic workspace so you can click around (or take screenshots).
// Usage: npm run seed   (uses DATABASE_PATH, default ./data/signalboard.db)
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db.js';
import { Store } from '../src/store.js';

const config = loadConfig();
const db = openDatabase(config.databasePath);
const store = new Store(db, config);

const email = process.env.SEED_EMAIL || 'demo@signalboard.local';
const password = process.env.SEED_PASSWORD || 'demo-password';
let user = store.findUserByEmail(email);
if (!user) user = await store.createUser({ email, name: 'Demo Admin', password });
if (store.getWorkspaceBySlug('demo')) {
  console.log('Demo workspace already exists. Log in with', email, '/', password);
  process.exit(0);
}
let ws = store.createWorkspace({ name: 'Acme Analytics', slug: 'demo', ownerId: user.id });
ws = store.setPlan(ws.id, 'pro');
const features = store.listBoards(ws.id)[0];
const bugs = store.createBoard(ws, { name: 'Bug reports', description: 'Something broken? Tell us here.' });

const people = Array.from({ length: 40 }, (_, i) => store.voterByEmail(ws.id, `customer${i + 1}@example.com`, `Customer ${i + 1}`));
const ideas = [
  [features, 'Dark mode', 'The dashboard is very bright at night. A dark theme would be great.', 'in_progress', 31],
  [features, 'Slack notifications for new reports', 'Post a message to a channel whenever a scheduled report finishes.', 'planned', 24],
  [features, 'Export charts as PNG', '', 'done', 18],
  [features, 'Two-factor authentication', 'Our security team requires 2FA for every SaaS tool.', 'planned', 15],
  [features, 'Custom date ranges on every chart', 'Right now only presets are available.', 'under_review', 12],
  [features, 'Zapier integration', '', 'open', 9],
  [features, 'Shareable read-only dashboards', 'Send a link to clients without creating accounts.', 'open', 7],
  [bugs, 'CSV import fails with semicolons', 'European CSV files use ; as a separator.', 'in_progress', 6],
  [bugs, 'Tooltip cut off on small screens', '', 'open', 3],
];
for (const [board, title, body, status, votes] of ideas) {
  let post = store.createPost(ws, { board, voter: people[votes % people.length], title, body });
  for (let i = 0; i < votes; i += 1) store.addVote(post.id, people[i].id);
  post = store.getPost(ws.id, post.id);
  if (status !== 'open') store.updatePostStatus({ ...ws, plan: 'free' }, post, status);
}
const dark = store.listPosts({ workspaceId: ws.id, q: 'Dark mode' }).posts[0];
store.addComment(dark, { voter: people[2], body: 'Yes please, my eyes will thank you.' });
store.addComment(dark, { user, body: 'We are on it! Expect a beta in the next release.', official: true });
store.saveChangelog(ws.id, { title: 'Export charts as PNG', tag: 'new', body: 'Every chart now has a **Download PNG** button.\n\n- Retina-quality output\n- Transparent backgrounds supported', publish: true });
store.saveChangelog(ws.id, { title: 'Faster dashboards', tag: 'improved', body: 'Dashboards with many widgets now load up to 3x faster.', publish: true });
console.log(`Seeded. Log in at ${config.baseUrl}/login with ${email} / ${password}`);
console.log(`Public board: ${config.baseUrl}/b/demo`);
