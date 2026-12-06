import { HttpError } from '../http.js';
import { planFor, ROADMAP_STATUSES } from '../plans.js';
import { hmac, safeEqual } from '../security.js';
import { boardIndexPage, postPage, kanbanPage, changelogPage, changelogRss, privateBoardPage } from '../views/board.js';

const PAGE_SIZE = 30;

export function registerPublicRoutes(router, h) {
  const { store, config } = h;

  /**
   * Resolve the workspace, the visitor, signed identification and private-board access.
   * Runs before every public board route.
   */
  const loadBoard = (ctx) => {
    const ws = store.getWorkspaceBySlug(ctx.params.ws);
    if (!ws) throw new HttpError(404, 'This board does not exist.');
    ctx.workspace = ws;
    ctx.plan = planFor(ws, config);
    h.ensureVisitor(ctx);
    ctx.voter = store.findVisitor(ws.id, ctx.visitorId);

    // Signed identification: ?email=&name=&sig=hex(hmac_sha256(identify_secret, lower(email)))
    const email = ctx.query.get('email');
    const sig = ctx.query.get('sig');
    if (email && sig && ctx.req.method === 'GET') {
      if (ctx.plan.identify && safeEqual(sig, hmac(ws.identify_secret, email.trim().toLowerCase()))) {
        const visitor = ctx.voter || store.getOrCreateVisitor(ws.id, ctx.visitorId);
        ctx.voter = store.identifyVoter(ws.id, visitor, { email, name: ctx.query.get('name') || '', verified: true });
      }
      // Always strip identity parameters from the URL.
      const clean = new URL(ctx.url);
      ['email', 'name', 'sig'].forEach((k) => clean.searchParams.delete(k));
      ctx.res.redirect(clean.pathname + clean.search);
      return;
    }

    if (!ws.is_public) {
      const isMember = ctx.user && store.membership(ws.id, ctx.user.id);
      if (!isMember && !ctx.voter?.verified) {
        ctx.res.html(privateBoardPage(ctx, ws), 403);
      }
    }
    ctx.showBranding = ctx.plan.branding;
  };

  /** Find or create the voter for a write action, attaching an email when one was supplied. */
  const voterForWrite = (ctx, { requireEmail }) => {
    let voter = ctx.voter || store.getOrCreateVisitor(ctx.workspace.id, ctx.visitorId);
    const email = String(ctx.body.email || '').trim();
    if (email) voter = store.identifyVoter(ctx.workspace.id, voter, { email, name: ctx.body.name });
    if (requireEmail && !voter.email) throw new HttpError(422, 'Please add your email so we can let you know about updates.');
    ctx.voter = voter;
    return voter;
  };

  const loadPost = (ctx) => {
    const post = store.getPost(ctx.workspace.id, ctx.params.id);
    if (!post) throw new HttpError(404, 'This idea does not exist.');
    ctx.post = post;
  };

  const embedSuffix = (ctx) => (ctx.embed ? '?embed=1' : '');

  router.get('/b/:ws', loadBoard, (ctx) => {
    const ws = ctx.workspace;
    const boards = store.listBoards(ws.id);
    const boardSlug = ctx.query.get('board');
    const board = boardSlug ? boards.find((b) => b.slug === boardSlug) || null : null;
    const page = Math.max(1, Math.min(20, Number(ctx.query.get('page')) || 1));
    const filters = {
      sort: ['top', 'new', 'trending'].includes(ctx.query.get('sort')) ? ctx.query.get('sort') : 'trending',
      status: ctx.query.get('status') || '',
      q: (ctx.query.get('q') || '').slice(0, 100),
      page,
    };
    const { posts, total } = store.listPosts({
      workspaceId: ws.id,
      boardId: board?.id,
      status: filters.status,
      statuses: filters.status ? null : ['open', 'under_review', 'planned', 'in_progress', 'done'],
      sort: filters.sort,
      q: filters.q,
      voterId: ctx.voter?.id,
      limit: PAGE_SIZE * page,
    });
    ctx.res.html(boardIndexPage(ctx, { workspace: ws, boards, board, posts, total, filters, showBranding: ctx.showBranding }));
  });

  router.get('/b/:ws/similar', loadBoard, (ctx) => {
    const q = (ctx.query.get('q') || '').slice(0, 200);
    ctx.res.json({ posts: store.similarPosts(ctx.workspace.id, q) });
  });

  router.post('/b/:ws/posts', loadBoard, async (ctx) => {
    h.requirePublicCsrf(ctx);
    h.rateLimit(ctx, h.limits.publicWrite, `pw:${ctx.ip}`);
    const ws = ctx.workspace;
    const boards = store.listBoards(ws.id);
    const board = boards.find((b) => b.slug === ctx.body.board) || boards[0];
    try {
      const voter = voterForWrite(ctx, { requireEmail: true });
      const post = store.createPost(ws, { board, voter, title: ctx.body.title, body: ctx.body.body });
      if (h.wantsJson(ctx)) return ctx.res.json({ post }, 201);
      h.redirectWith(ctx, `/b/${ws.slug}/p/${post.id}${embedSuffix(ctx)}`, { notice: 'Thanks! Your idea was posted and you have voted for it.' });
    } catch (err) {
      if (!(err instanceof HttpError) || err.status !== 422) throw err;
      if (h.wantsJson(ctx)) return ctx.res.json({ error: err.message }, 422);
      const { posts, total } = store.listPosts({ workspaceId: ws.id, voterId: ctx.voter?.id, sort: 'trending', limit: PAGE_SIZE });
      ctx.res.html(
        boardIndexPage(ctx, {
          workspace: ws,
          boards,
          board: null,
          posts,
          total,
          filters: { sort: 'trending', status: '', q: '' },
          error: err.message,
          values: ctx.body,
          showBranding: ctx.showBranding,
        }),
        422,
      );
    }
  });

  router.get('/b/:ws/p/:id', loadBoard, loadPost, (ctx) => {
    const ws = ctx.workspace;
    const post = { ...ctx.post, voted: store.hasVoted(ctx.post.id, ctx.voter?.id) };
    const mergedTarget = post.merged_into ? store.getPost(ws.id, post.merged_into) : null;
    ctx.res.html(postPage(ctx, { workspace: ws, post, comments: store.listComments(post.id), mergedTarget, showBranding: ctx.showBranding }));
  });

  router.post('/b/:ws/p/:id/vote', loadBoard, loadPost, (ctx) => {
    h.requirePublicCsrf(ctx);
    h.rateLimit(ctx, h.limits.publicWrite, `pw:${ctx.ip}`);
    const voter = voterForWrite(ctx, { requireEmail: false });
    const result = store.toggleVote(ctx.post, voter);
    if (h.wantsJson(ctx)) return ctx.res.json(result);
    ctx.res.redirect(h.back(ctx, `/b/${ctx.workspace.slug}/p/${ctx.post.id}${embedSuffix(ctx)}`));
  });

  router.post('/b/:ws/p/:id/comments', loadBoard, loadPost, (ctx) => {
    h.requirePublicCsrf(ctx);
    h.rateLimit(ctx, h.limits.publicWrite, `pw:${ctx.ip}`);
    const url = `/b/${ctx.workspace.slug}/p/${ctx.post.id}${embedSuffix(ctx)}`;
    if (ctx.post.merged_into) throw new HttpError(422, 'This idea was merged; comment on the main idea instead.');
    try {
      const voter = voterForWrite(ctx, { requireEmail: true });
      store.addComment(ctx.post, { voter, body: ctx.body.body });
      h.redirectWith(ctx, url, { notice: 'Comment added' });
    } catch (err) {
      if (!(err instanceof HttpError) || err.status !== 422) throw err;
      h.redirectWith(ctx, url, { error: err.message });
    }
  });

  router.get('/b/:ws/kanban', loadBoard, (ctx) => {
    const ws = ctx.workspace;
    const { posts } = store.listPosts({ workspaceId: ws.id, statuses: ROADMAP_STATUSES, sort: 'top', limit: 200 });
    const columns = {};
    for (const p of posts) (columns[p.status] ||= []).push(p);
    ctx.res.html(kanbanPage(ctx, { workspace: ws, columns, showBranding: ctx.showBranding }));
  });

  router.get('/b/:ws/roadmap', (ctx) => {
    const qs = ctx.query.toString();
    ctx.res.redirect(`/b/${ctx.params.ws}/kanban${qs ? `?${qs}` : ''}`);
  });

  router.get('/b/:ws/changelog', loadBoard, (ctx) => {
    ctx.res.html(changelogPage(ctx, { workspace: ctx.workspace, entries: store.listChangelog(ctx.workspace.id), showBranding: ctx.showBranding }));
  });

  router.get('/b/:ws/changelog.rss', (ctx) => {
    const ws = store.getWorkspaceBySlug(ctx.params.ws);
    if (!ws || !ws.is_public) throw new HttpError(404, 'Feed not found.');
    ctx.res.text(changelogRss(config, ws, store.listChangelog(ws.id, { limit: 30 })), 200, 'application/rss+xml; charset=utf-8');
  });
}
