import { html, markdown, excerpt, timeAgo } from '../html.js';
import { STATUSES, CHANGELOG_TAGS, PLANS } from '../plans.js';
import { appPage, statusBadge, csrfField } from './layout.js';

export function workspacesPage(ctx, { workspaces, error }) {
  return appPage(ctx, {
    title: 'Your workspaces',
    body: html`<h1>Your workspaces</h1>
    ${error ? html`<div class="flash err">${error}</div>` : ''}
    <div class="grid">
      ${workspaces.map(
        (w) => html`<a class="card ws-card" href="/app/${w.slug}"><strong>${w.name}</strong><span class="muted small">/b/${w.slug} · ${PLANS[w.plan]?.name || w.plan}</span></a>`,
      )}
      <form method="post" action="/app" class="card stack">
        ${csrfField(ctx.csrf)}
        <h2 class="h3">New workspace</h2>
        <label>Name<input name="name" required maxlength="80"></label>
        <label>URL <span class="muted small">(optional)</span><input name="slug" maxlength="40" pattern="[a-z0-9-]*" placeholder="my-product"></label>
        <button class="btn">Create workspace</button>
      </form>
    </div>`,
  });
}

function statusSelect(ctx, ws, post) {
  return html`<form method="post" action="/app/${ws.slug}/posts/${post.id}/status" class="inline" data-autosubmit>
    ${csrfField(ctx.csrf)}
    <select name="status" aria-label="Status" data-autosubmit>
      ${STATUSES.map((s) => html`<option value="${s.id}" ${post.status === s.id ? html`selected` : ''}>${s.label}</option>`)}
    </select>
    <noscript><button class="btn sm">Save</button></noscript>
  </form>`;
}

export function dashboardPage(ctx, { workspace, stats, posts, total, boards, filters, plan }) {
  const ws = workspace;
  const statusCounts = STATUSES.map((s) => ({ ...s, n: stats.byStatus[s.id] || 0 }));
  const body = html`
  <div class="row between wrap-sm"><h1>${ws.name}</h1><span class="muted small">Plan: <strong>${plan.name}</strong></span></div>
  <div class="stats">
    <div class="stat card"><span class="n">${stats.posts}</span><span class="muted small">ideas</span></div>
    <div class="stat card"><span class="n">${stats.votes}</span><span class="muted small">votes</span></div>
    <div class="stat card"><span class="n">${stats.voters}</span><span class="muted small">people engaged</span></div>
    <div class="stat card"><span class="n">${stats.postsLast30}</span><span class="muted small">new ideas, 30 days</span></div>
    <div class="stat card"><span class="n">${stats.votesLast30}</span><span class="muted small">votes, 30 days</span></div>
  </div>
  <div class="status-bar card">
    ${statusCounts.map((s) => html`<a href="/app/${ws.slug}?status=${s.id}" class="${filters.status === s.id ? 'active' : ''}"><span class="dot" style="background:${s.color}"></span>${s.label} <strong>${s.n}</strong></a>`)}
    <a href="/app/${ws.slug}" class="${!filters.status ? 'active' : ''}">All</a>
  </div>
  <form class="toolbar row gap wrap-sm" method="get">
    ${filters.status ? html`<input type="hidden" name="status" value="${filters.status}">` : ''}
    <input type="search" name="q" value="${filters.q || ''}" placeholder="Search" class="grow">
    <select name="board" data-autosubmit><option value="">All boards</option>${boards.map((b) => html`<option value="${b.slug}" ${filters.board === b.slug ? html`selected` : ''}>${b.name}</option>`)}</select>
    <select name="sort" data-autosubmit>${[['top', 'Most votes'], ['trending', 'Trending'], ['new', 'Newest']].map(([v, l]) => html`<option value="${v}" ${filters.sort === v ? html`selected` : ''}>${l}</option>`)}</select>
    ${plan.csvExport ? html`<a class="btn ghost sm" href="/app/${ws.slug}/export.csv">Export CSV</a>` : ''}
  </form>
  <table class="table posts-table">
    <thead><tr><th class="num">Votes</th><th>Idea</th><th>Board</th><th>Status</th><th class="hide-sm">Age</th></tr></thead>
    <tbody>
      ${posts.length
        ? posts.map(
            (p) => html`<tr>
              <td class="num"><strong>${p.vote_count}</strong></td>
              <td><a href="/app/${ws.slug}/posts/${p.id}">${p.pinned ? '📌 ' : ''}${p.title}</a>${p.body ? html`<div class="muted small">${excerpt(p.body, 110)}</div>` : ''}</td>
              <td class="small">${p.board_name}</td>
              <td>${statusSelect(ctx, ws, p)}</td>
              <td class="small muted hide-sm">${timeAgo(p.created_at)}</td>
            </tr>`,
          )
        : html`<tr><td colspan="5" class="center muted">No ideas match. Share your board link to start collecting feedback: <a href="/b/${ws.slug}">/b/${ws.slug}</a></td></tr>`}
    </tbody>
  </table>
  ${total > posts.length ? html`<p class="muted small center">Showing ${posts.length} of ${total}. Use search or filters to narrow down.</p>` : ''}`;
  return appPage(ctx, { title: ws.name, body, workspace: ws, active: 'dashboard' });
}

export function adminPostPage(ctx, { workspace, post, comments, voters, boards, mergeCandidates }) {
  const ws = workspace;
  const action = (path) => `/app/${ws.slug}/posts/${post.id}/${path}`;
  const body = html`
  <p><a href="/app/${ws.slug}" class="small">← Back to feedback</a></p>
  <div class="two-col">
    <div>
      <article class="card">
        <div class="row between top"><h1 class="h2">${post.title}</h1>${statusBadge(post.status)}</div>
        <div class="meta small muted">${post.vote_count} votes · ${post.board_name} · ${post.author_email ? html`by ${post.author_name || ''} &lt;${post.author_email}&gt; · ` : ''}${timeAgo(post.created_at)}</div>
        <div class="content">${markdown(post.body)}</div>
        <details><summary class="small">Edit post</summary>
          <form method="post" action="${action('edit')}" class="stack">
            ${csrfField(ctx.csrf)}
            <label>Title<input name="title" value="${post.title}" required maxlength="140"></label>
            <label>Details<textarea name="body" rows="5">${post.body}</textarea></label>
            <label>Board<select name="board_id">${boards.map((b) => html`<option value="${b.id}" ${b.id === post.board_id ? html`selected` : ''}>${b.name}</option>`)}</select></label>
            <button class="btn sm">Save changes</button>
          </form>
        </details>
      </article>
      <section>
        <h2 class="h3">Comments</h2>
        ${comments.map(
          (c) => html`<div class="comment card${c.is_official ? ' official' : ''}">
            <div class="row between small"><span><strong>${c.author_name || 'Anonymous'}</strong>${c.is_official ? ' · Team' : ''} <span class="muted">· ${timeAgo(c.created_at)}</span></span>
            <form method="post" action="${action(`comments/${c.id}/delete`)}" class="inline">${csrfField(ctx.csrf)}<button class="link danger small">Delete</button></form></div>
            <div class="content">${markdown(c.body)}</div>
          </div>`,
        )}
        <form method="post" action="${action('comments')}" class="card stack">
          ${csrfField(ctx.csrf)}
          <label>Reply as the team<textarea name="body" rows="3" required></textarea></label>
          <button class="btn">Post official reply</button>
        </form>
      </section>
    </div>
    <aside class="stack">
      <section class="card stack">
        <h2 class="h3">Status</h2>
        <form method="post" action="${action('status')}" class="stack">
          ${csrfField(ctx.csrf)}
          <select name="status">${STATUSES.map((s) => html`<option value="${s.id}" ${post.status === s.id ? html`selected` : ''}>${s.label}</option>`)}</select>
          <button class="btn block">Update status</button>
          <p class="muted small">Voters with an email are notified on Pro and Business.</p>
        </form>
        <form method="post" action="${action('pin')}">${csrfField(ctx.csrf)}<input type="hidden" name="pinned" value="${post.pinned ? '0' : '1'}"><button class="btn ghost block">${post.pinned ? 'Unpin' : 'Pin to top'}</button></form>
      </section>
      <section class="card stack">
        <h2 class="h3">Merge duplicate</h2>
        <form method="post" action="${action('merge')}" class="stack">
          ${csrfField(ctx.csrf)}
          <select name="target_id" required><option value="">Merge this into…</option>${mergeCandidates.map((p) => html`<option value="${p.id}">${p.title} (${p.vote_count})</option>`)}</select>
          <button class="btn ghost block">Merge</button>
        </form>
      </section>
      <section class="card">
        <h2 class="h3">Voters (${voters.length})</h2>
        <ul class="plain-list small">${voters.slice(0, 100).map((v) => html`<li>${v.name || v.email || 'Anonymous visitor'}${v.email && v.name ? html` <span class="muted">${v.email}</span>` : ''}${v.verified ? ' ✓' : ''}</li>`)}</ul>
      </section>
      <form method="post" action="${action('delete')}" data-confirm="Delete this post permanently?">${csrfField(ctx.csrf)}<button class="btn danger block">Delete post</button></form>
    </aside>
  </div>`;
  return appPage(ctx, { title: post.title, body, workspace: ws, active: 'dashboard' });
}

export function boardsPage(ctx, { workspace, boards, plan }) {
  const ws = workspace;
  const body = html`<h1>Boards</h1>
  <p class="muted">Use boards to separate feature requests, bug reports or product areas. ${plan.boards === Infinity ? '' : html`Your plan includes ${plan.boards} board.`}</p>
  <div class="stack">
    ${boards.map(
      (b) => html`<div class="card row gap wrap-sm">
        <form method="post" action="/app/${ws.slug}/boards/${b.id}" class="row gap grow wrap-sm">
          ${csrfField(ctx.csrf)}
          <input name="name" value="${b.name}" required maxlength="60" aria-label="Board name">
          <input name="description" value="${b.description}" maxlength="280" class="grow" aria-label="Description" placeholder="Description">
          <button class="btn sm ghost">Save</button>
        </form>
        <span class="muted small">${b.post_count} posts · /b/${ws.slug}?board=${b.slug}</span>
        <form method="post" action="/app/${ws.slug}/boards/${b.id}/delete" data-confirm="Delete this board and all of its posts?">${csrfField(ctx.csrf)}<button class="link danger small">Delete</button></form>
      </div>`,
    )}
    <form method="post" action="/app/${ws.slug}/boards" class="card row gap wrap-sm">
      ${csrfField(ctx.csrf)}
      <input name="name" required maxlength="60" placeholder="New board name">
      <input name="description" maxlength="280" class="grow" placeholder="Description (optional)">
      <button class="btn sm">Add board</button>
    </form>
  </div>`;
  return appPage(ctx, { title: 'Boards', body, workspace: ws, active: 'boards' });
}

export function changelogAdminPage(ctx, { workspace, entries, editing }) {
  const ws = workspace;
  const e = editing || {};
  const body = html`<h1>Changelog</h1>
  <div class="two-col">
    <div class="stack">
      ${entries.length
        ? entries.map(
            (x) => html`<div class="card">
              <div class="row between"><strong>${x.title}</strong><span class="small muted">${x.published_at ? `Published ${timeAgo(x.published_at)}` : 'Draft'}</span></div>
              <p class="muted small">${excerpt(x.body, 140)}</p>
              <div class="row gap small"><a href="/app/${ws.slug}/changelog?edit=${x.id}">Edit</a>
              <form method="post" action="/app/${ws.slug}/changelog/${x.id}/delete" class="inline" data-confirm="Delete this entry?">${csrfField(ctx.csrf)}<button class="link danger">Delete</button></form></div>
            </div>`,
          )
        : html`<div class="card empty"><p>No entries yet. Announce your first release.</p></div>`}
    </div>
    <form method="post" action="/app/${ws.slug}/changelog${e.id ? `/${e.id}` : ''}" class="card stack">
      ${csrfField(ctx.csrf)}
      <h2 class="h3">${e.id ? 'Edit entry' : 'New entry'}</h2>
      <label>Title<input name="title" required maxlength="140" value="${e.title || ''}"></label>
      <label>Tag<select name="tag">${CHANGELOG_TAGS.map((t) => html`<option value="${t}" ${e.tag === t ? html`selected` : ''}>${t}</option>`)}</select></label>
      <label>Body <span class="muted small">(Markdown: **bold**, *italic*, lists, [links](https://…))</span><textarea name="body" rows="10">${e.body || ''}</textarea></label>
      <label class="check"><input type="checkbox" name="publish" value="1" ${e.published_at || !e.id ? html`checked` : ''}> Published</label>
      <button class="btn">${e.id ? 'Save entry' : 'Create entry'}</button>
      ${e.id ? html`<a class="small" href="/app/${ws.slug}/changelog">Cancel</a>` : ''}
    </form>
  </div>`;
  return appPage(ctx, { title: 'Changelog', body, workspace: ws, active: 'changelog' });
}

export function settingsPage(ctx, { workspace, plan, members, apiKeys, newKey, billingEnabled, isOwner }) {
  const ws = workspace;
  const base = ctx.config.baseUrl;
  const snippet = `<script src="${base}/widget.js" data-workspace="${ws.slug}" async></script>`;
  const identifyExample = `// On your server: sign the logged-in user's email\nconst sig = crypto.createHmac('sha256', SIGNALBOARD_SECRET).update(user.email.toLowerCase()).digest('hex');\n// Then pass it to the widget\n<script src="${base}/widget.js" data-workspace="${ws.slug}" data-email="{{email}}" data-name="{{name}}" data-signature="{{sig}}" async></script>`;
  const body = html`<h1>Settings</h1>
  <div class="settings stack">
    <section class="card stack">
      <h2 class="h3">General</h2>
      <form method="post" action="/app/${ws.slug}/settings" class="stack">
        ${csrfField(ctx.csrf)}
        <label>Workspace name<input name="name" value="${ws.name}" required maxlength="80"></label>
        <label>Accent colour<input type="color" name="accent_color" value="${ws.accent_color}"></label>
        <label class="check"><input type="checkbox" name="is_public" value="1" ${ws.is_public ? html`checked` : ''} ${plan.privateBoard ? '' : html`disabled`}> Board is public ${plan.privateBoard ? '' : html`<span class="muted small">(private boards need Pro)</span>`}</label>
        ${plan.privateBoard ? '' : html`<input type="hidden" name="is_public" value="1">`}
        <button class="btn sm">Save</button>
      </form>
    </section>

    <section class="card stack">
      <h2 class="h3">Embed the widget</h2>
      <p class="muted small">Paste this before the closing body tag of your app or website. It adds a Feedback button that opens your board in a slide-over.</p>
      <pre class="code">${snippet}</pre>
      <p class="small">Public link: <a href="/b/${ws.slug}" target="_blank">${base}/b/${ws.slug}</a></p>
    </section>

    <section class="card stack">
      <h2 class="h3">Plan and billing</h2>
      <p>Current plan: <strong>${plan.name}</strong>${plan.priceMonthly ? ` · $${plan.priceMonthly}/month` : ''}</p>
      ${ctx.config.selfHosted
        ? html`<p class="muted small">Self-hosted license: every feature is unlocked.</p>`
        : billingEnabled && isOwner
          ? html`<div class="row gap wrap-sm">
              ${ws.plan !== 'pro' ? html`<form method="post" action="/app/${ws.slug}/billing/checkout">${csrfField(ctx.csrf)}<input type="hidden" name="plan" value="pro"><button class="btn sm">${ws.plan === 'business' ? 'Switch to' : 'Upgrade to'} Pro, $19/mo</button></form>` : ''}
              ${ws.plan !== 'business' ? html`<form method="post" action="/app/${ws.slug}/billing/checkout">${csrfField(ctx.csrf)}<input type="hidden" name="plan" value="business"><button class="btn sm">Upgrade to Business, $49/mo</button></form>` : ''}
              ${ws.stripe_customer_id ? html`<form method="post" action="/app/${ws.slug}/billing/portal">${csrfField(ctx.csrf)}<button class="btn ghost sm">Manage billing</button></form>` : ''}
            </div>`
          : html`<p class="muted small">${isOwner ? 'Billing is not configured on this server.' : 'Only the workspace owner can change the plan.'}</p>`}
    </section>

    <section class="card stack">
      <h2 class="h3">Team</h2>
      <ul class="plain-list">${members.map(
        (m) => html`<li class="row between"><span>${m.name} <span class="muted small">${m.email} · ${m.role}</span></span>
          ${m.role !== 'owner' && isOwner ? html`<form method="post" action="/app/${ws.slug}/members/${m.id}/delete">${csrfField(ctx.csrf)}<button class="link danger small">Remove</button></form>` : ''}</li>`,
      )}</ul>
      ${isOwner
        ? html`<form method="post" action="/app/${ws.slug}/members" class="row gap wrap-sm">${csrfField(ctx.csrf)}<input type="email" name="email" required placeholder="teammate@company.com" class="grow"><button class="btn sm">Add admin</button></form>
          <p class="muted small">Your plan allows ${plan.admins === Infinity ? 'unlimited' : plan.admins} admin${plan.admins === 1 ? '' : 's'}. Teammates need a Signalboard account first.</p>`
        : ''}
    </section>

    <section class="card stack">
      <h2 class="h3">User identification <span class="badge" style="--badge:#0f766e">Business</span></h2>
      ${plan.identify
        ? html`<p class="muted small">Sign each user's email with this secret so votes are tied to real accounts without a second login. Keep it on your server.</p>
          <pre class="code">${ws.identify_secret}</pre>
          <pre class="code">${identifyExample}</pre>
          <form method="post" action="/app/${ws.slug}/settings/rotate-secret">${csrfField(ctx.csrf)}<button class="btn ghost sm">Rotate secret</button></form>`
        : html`<p class="muted small">Upgrade to Business to identify logged-in users automatically.</p>`}
    </section>

    <section class="card stack">
      <h2 class="h3">API keys <span class="badge" style="--badge:#0f766e">Business</span></h2>
      ${newKey ? html`<div class="flash ok">New key (copy it now, it will not be shown again): <code>${newKey}</code></div>` : ''}
      ${plan.api
        ? html`<ul class="plain-list">${apiKeys.map(
            (k) => html`<li class="row between"><span>${k.name} <code>${k.prefix}…</code> <span class="muted small">${k.last_used_at ? `used ${timeAgo(k.last_used_at)}` : 'never used'}</span></span>
              <form method="post" action="/app/${ws.slug}/api-keys/${k.id}/delete">${csrfField(ctx.csrf)}<button class="link danger small">Revoke</button></form></li>`,
          )}</ul>
          <form method="post" action="/app/${ws.slug}/api-keys" class="row gap">${csrfField(ctx.csrf)}<input name="name" placeholder="Key name, e.g. Zendesk" class="grow"><button class="btn sm">Create key</button></form>
          <p class="muted small">See the API reference in the README. Authenticate with <code>Authorization: Bearer sb_…</code>.</p>`
        : html`<p class="muted small">Upgrade to Business to use the REST API.</p>`}
    </section>

    ${isOwner
      ? html`<section class="card stack danger-zone">
          <h2 class="h3">Delete workspace</h2>
          <p class="muted small">Permanently deletes every board, post, vote and changelog entry. Type the workspace URL to confirm.</p>
          <form method="post" action="/app/${ws.slug}/delete" class="row gap wrap-sm">${csrfField(ctx.csrf)}<input name="confirm" placeholder="${ws.slug}" required><button class="btn danger sm">Delete workspace</button></form>
        </section>`
      : ''}
  </div>`;
  return appPage(ctx, { title: 'Settings', body, workspace: ws, active: 'settings' });
}
