import { html, markdown, excerpt, timeAgo, escapeHtml } from '../html.js';
import { STATUSES, ROADMAP_STATUSES, statusInfo } from '../plans.js';
import { boardPage, statusBadge, csrfField, errorBox } from './layout.js';

const withEmbed = (ctx, href) => (ctx.embed ? `${href}${href.includes('?') ? '&' : '?'}embed=1` : href);

function voteButton(ctx, workspace, post) {
  return html`<form method="post" action="/b/${workspace.slug}/p/${post.id}/vote" class="vote-form" data-vote>
    ${csrfField(ctx.publicCsrf)}
    <button class="vote${post.voted ? ' voted' : ''}" aria-pressed="${post.voted ? 'true' : 'false'}" title="${post.voted ? 'Remove vote' : 'Upvote'}">
      <span class="arrow">▲</span><span class="count" data-count>${post.vote_count}</span>
    </button>
  </form>`;
}

function identityFields(ctx) {
  if (ctx.voter?.email) return '';
  return html`<div class="identity">
    <label>Your email <span class="muted small">(to hear when it ships)</span><input type="email" name="email" required autocomplete="email"></label>
    <label>Name <span class="muted small">(optional)</span><input name="name" autocomplete="name"></label>
  </div>`;
}

export function boardIndexPage(ctx, { workspace, boards, board, posts, total, filters, error, values = {}, showBranding }) {
  const base = `/b/${workspace.slug}`;
  const qs = (patch) => {
    const p = new URLSearchParams();
    const merged = { board: board?.slug, sort: filters.sort, status: filters.status, q: filters.q, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    if (ctx.embed) p.set('embed', '1');
    const s = p.toString();
    return s ? `${base}?${s}` : base;
  };
  const body = html`
  <div class="board-layout">
    <aside class="sidebar">
      <section class="card">
        <h2 class="h3">Share an idea</h2>
        ${errorBox(error)}
        <form method="post" action="${base}/posts${ctx.embed ? '?embed=1' : ''}" class="stack" data-new-post>
          ${csrfField(ctx.publicCsrf)}
          <label>Title<input name="title" required minlength="3" maxlength="140" placeholder="Short, descriptive title" value="${values.title || ''}" data-similar-source="${base}/similar"></label>
          <div class="similar" data-similar hidden></div>
          <label>Details<textarea name="body" rows="4" maxlength="5000" placeholder="What problem would this solve for you?">${values.body || ''}</textarea></label>
          ${boards.length > 1
            ? html`<label>Board<select name="board">${boards.map((b) => html`<option value="${b.slug}" ${b.id === (board?.id ?? boards[0].id) ? html`selected` : ''}>${b.name}</option>`)}</select></label>`
            : html`<input type="hidden" name="board" value="${boards[0].slug}">`}
          ${identityFields(ctx)}
          <button class="btn block">Submit idea</button>
        </form>
      </section>
      ${boards.length > 1
        ? html`<section class="card"><h2 class="h3">Boards</h2><ul class="plain-list">
            <li><a class="${!board ? 'active' : ''}" href="${qs({ board: '' })}">All boards</a></li>
            ${boards.map((b) => html`<li><a class="${board?.id === b.id ? 'active' : ''}" href="${qs({ board: b.slug })}">${b.name} <span class="muted">${b.post_count}</span></a></li>`)}
          </ul></section>`
        : ''}
    </aside>
    <section class="posts">
      ${board?.description ? html`<p class="muted">${board.description}</p>` : ''}
      <form class="toolbar row gap wrap-sm" method="get" action="${base}">
        ${board ? html`<input type="hidden" name="board" value="${board.slug}">` : ''}
        ${ctx.embed ? html`<input type="hidden" name="embed" value="1">` : ''}
        <input type="search" name="q" placeholder="Search ideas" value="${filters.q || ''}" class="grow">
        <select name="sort" data-autosubmit>
          ${[['trending', 'Trending'], ['top', 'Top'], ['new', 'Newest']].map(([v, l]) => html`<option value="${v}" ${filters.sort === v ? html`selected` : ''}>${l}</option>`)}
        </select>
        <select name="status" data-autosubmit>
          <option value="">Any status</option>
          ${STATUSES.map((s) => html`<option value="${s.id}" ${filters.status === s.id ? html`selected` : ''}>${s.label}</option>`)}
        </select>
        <noscript><button class="btn sm">Filter</button></noscript>
      </form>
      ${posts.length
        ? html`<ul class="post-list">${posts.map(
            (p) => html`<li class="post-item card">
              ${voteButton(ctx, workspace, p)}
              <div class="grow">
                <a class="post-title" href="${withEmbed(ctx, `${base}/p/${p.id}`)}">${p.pinned ? html`<span class="pin" title="Pinned">📌</span> ` : ''}${p.title}</a>
                ${p.body ? html`<p class="muted small">${excerpt(p.body)}</p>` : ''}
                <div class="meta small muted">${statusBadge(p.status)} <span>${p.board_name}</span> · <span>${p.comment_count} comment${p.comment_count === 1 ? '' : 's'}</span></div>
              </div>
            </li>`,
          )}</ul>
          ${total > posts.length ? html`<p class="center"><a class="btn ghost" href="${qs({ page: String((filters.page || 1) + 1) })}">Load more</a></p>` : ''}`
        : html`<div class="card empty"><p>No ideas here yet. Be the first to share one.</p></div>`}
    </section>
  </div>`;
  return boardPage(ctx, { workspace, title: board ? board.name : 'Feedback', body, showBranding });
}

export function postPage(ctx, { workspace, post, comments, mergedTarget, error, showBranding }) {
  const base = `/b/${workspace.slug}`;
  const body = html`
  <p><a href="${withEmbed(ctx, base)}" class="small">← All ideas</a></p>
  ${mergedTarget ? html`<div class="flash">This idea was merged into <a href="${withEmbed(ctx, `${base}/p/${mergedTarget.id}`)}">${mergedTarget.title}</a>.</div>` : ''}
  <article class="card post-detail">
    <div class="row gap top">
      ${voteButton(ctx, workspace, post)}
      <div class="grow">
        <h1 class="h2">${post.title}</h1>
        <div class="meta small muted">${statusBadge(post.status)} ${post.board_name} · posted ${post.author_name ? html`by ${post.author_name} ` : ''}${timeAgo(post.created_at)}</div>
        <div class="content">${markdown(post.body)}</div>
      </div>
    </div>
  </article>
  <section class="comments">
    <h2 class="h3">${comments.length} comment${comments.length === 1 ? '' : 's'}</h2>
    ${comments.map(
      (c) => html`<div class="comment card${c.is_official ? ' official' : ''}">
        <div class="small"><strong>${c.author_name || 'Anonymous'}</strong>${c.is_official ? html` <span class="badge" style="--badge:var(--accent)">Team</span>` : ''} <span class="muted">· ${timeAgo(c.created_at)}</span></div>
        <div class="content">${markdown(c.body)}</div>
      </div>`,
    )}
    ${post.merged_into
      ? ''
      : html`<form method="post" action="${base}/p/${post.id}/comments${ctx.embed ? '?embed=1' : ''}" class="card stack">
          ${errorBox(error)}
          ${csrfField(ctx.publicCsrf)}
          <label>Add a comment<textarea name="body" rows="3" required maxlength="3000"></textarea></label>
          ${identityFields(ctx)}
          <button class="btn">Comment</button>
        </form>`}
  </section>`;
  return boardPage(ctx, { workspace, title: post.title, body, showBranding });
}

export function roadmapPage(ctx, { workspace, columns, showBranding }) {
  const base = `/b/${workspace.slug}`;
  const body = html`<div class="roadmap">
    ${ROADMAP_STATUSES.map((id) => {
      const s = statusInfo(id);
      const posts = columns[id] || [];
      return html`<section class="column">
        <h2 class="h3"><span class="dot" style="background:${s.color}"></span>${s.label} <span class="muted">${posts.length}</span></h2>
        ${posts.length
          ? posts.map(
              (p) => html`<a class="card roadmap-card" href="${withEmbed(ctx, `${base}/p/${p.id}`)}">
                <strong>${p.title}</strong>
                <span class="small muted">▲ ${p.vote_count} · ${p.board_name}</span>
              </a>`,
            )
          : html`<p class="muted small">Nothing here yet.</p>`}
      </section>`;
    })}
  </div>`;
  return boardPage(ctx, { workspace, title: 'Roadmap', body, active: 'roadmap', showBranding });
}

export function changelogPage(ctx, { workspace, entries, showBranding }) {
  const body = html`<div class="changelog">
    <p class="small"><a href="/b/${workspace.slug}/changelog.rss">RSS feed</a></p>
    ${entries.length
      ? entries.map(
          (e) => html`<article class="card entry" id="entry-${e.id}">
            <div class="small muted"><span class="tag tag-${e.tag}">${e.tag}</span> ${new Date(e.published_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</div>
            <h2 class="h3">${e.title}</h2>
            <div class="content">${markdown(e.body)}</div>
          </article>`,
        )
      : html`<div class="card empty"><p>No updates published yet.</p></div>`}
  </div>`;
  return boardPage(ctx, { workspace, title: 'Changelog', body, active: 'changelog', showBranding });
}

export function changelogRss(config, workspace, entries) {
  const link = `${config.baseUrl}/b/${workspace.slug}/changelog`;
  const items = entries
    .map(
      (e) => `<item><title>${escapeHtml(e.title)}</title><link>${link}#entry-${e.id}</link><guid isPermaLink="false">${workspace.slug}-changelog-${e.id}</guid><pubDate>${new Date(e.published_at).toUTCString()}</pubDate><description>${escapeHtml(markdown(e.body).value)}</description></item>`,
    )
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${escapeHtml(workspace.name)} changelog</title><link>${link}</link><description>Product updates from ${escapeHtml(workspace.name)}</description>${items}</channel></rss>`;
}

export function privateBoardPage(ctx, workspace) {
  return boardPage(ctx, {
    workspace,
    title: 'Private board',
    body: html`<section class="card center narrow"><h1 class="h2">This board is private</h1><p class="muted">Open it from inside ${workspace.name} to sign in automatically.</p></section>`,
    showBranding: false,
  });
}
