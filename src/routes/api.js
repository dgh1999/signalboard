import { HttpError } from '../http.js';
import { planFor, STATUS_IDS } from '../plans.js';

/** Public REST API (Business plan). Authenticate with `Authorization: Bearer sb_...`. */
export function registerApiRoutes(router, h) {
  const { store, config } = h;

  const auth = (ctx) => {
    const header = ctx.req.headers.authorization || '';
    const key = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const ws = store.workspaceForApiKey(key);
    if (!ws) throw new HttpError(401, 'Missing or invalid API key.');
    if (!planFor(ws, config).api) throw new HttpError(402, 'The REST API requires the Business plan.');
    h.rateLimit(ctx, h.limits.api, `api:${ws.id}`);
    ctx.workspace = ws;
  };

  const serialize = (p) => ({
    id: p.id,
    title: p.title,
    body: p.body,
    status: p.status,
    board: p.board_slug,
    votes: p.vote_count,
    comments: p.comment_count,
    pinned: Boolean(p.pinned),
    merged_into: p.merged_into ?? null,
    url: `${config.baseUrl}/b/${p.workspace_slug || ''}/p/${p.id}`,
    created_at: p.created_at,
    updated_at: p.updated_at,
  });
  const withSlug = (ctx, p) => serialize({ ...p, workspace_slug: ctx.workspace.slug });

  const loadPost = (ctx) => {
    const p = store.getPost(ctx.workspace.id, ctx.params.id);
    if (!p) throw new HttpError(404, 'Post not found.');
    ctx.post = p;
  };

  router.get('/api/v1/boards', auth, (ctx) => {
    ctx.res.json({ boards: store.listBoards(ctx.workspace.id).map((b) => ({ slug: b.slug, name: b.name, description: b.description, posts: b.post_count })) });
  });

  router.get('/api/v1/posts', auth, (ctx) => {
    const boardSlug = ctx.query.get('board');
    const board = boardSlug ? store.getBoard(ctx.workspace.id, boardSlug) : null;
    if (boardSlug && !board) throw new HttpError(404, 'Board not found.');
    const status = ctx.query.get('status');
    if (status && !STATUS_IDS.includes(status)) throw new HttpError(422, `status must be one of ${STATUS_IDS.join(', ')}`);
    const limit = Math.min(Number(ctx.query.get('limit')) || 50, 200);
    const offset = Math.max(Number(ctx.query.get('offset')) || 0, 0);
    const { posts, total } = store.listPosts({
      workspaceId: ctx.workspace.id,
      boardId: board?.id,
      status,
      q: ctx.query.get('q') || '',
      sort: ctx.query.get('sort') || 'top',
      limit,
      offset,
    });
    ctx.res.json({ posts: posts.map((p) => withSlug(ctx, p)), total, limit, offset });
  });

  router.post('/api/v1/posts', auth, (ctx) => {
    const { board: boardSlug, title, body, email, name } = ctx.body;
    const board = boardSlug ? store.getBoard(ctx.workspace.id, boardSlug) : store.listBoards(ctx.workspace.id)[0];
    if (!board) throw new HttpError(404, 'Board not found.');
    const voter = email ? store.voterByEmail(ctx.workspace.id, email, name) : null;
    const post = store.createPost(ctx.workspace, { board, voter, title, body });
    ctx.res.json({ post: withSlug(ctx, post) }, 201);
  });

  router.get('/api/v1/posts/:id', auth, loadPost, (ctx) => {
    ctx.res.json({
      post: withSlug(ctx, ctx.post),
      comments: store.listComments(ctx.post.id).map((c) => ({ id: c.id, body: c.body, author: c.author_name, official: Boolean(c.is_official), created_at: c.created_at })),
    });
  });

  router.patch('/api/v1/posts/:id', auth, loadPost, (ctx) => {
    let post = ctx.post;
    const { status, title, body, board } = ctx.body;
    if (title !== undefined || body !== undefined || board !== undefined) {
      const target = board ? store.getBoard(ctx.workspace.id, board) : null;
      if (board && !target) throw new HttpError(404, 'Board not found.');
      post = store.updatePost(post, { title, body, boardId: target?.id });
    }
    if (status !== undefined) post = store.updatePostStatus(ctx.workspace, post, status);
    ctx.res.json({ post: withSlug(ctx, post) });
  });

  router.delete('/api/v1/posts/:id', auth, loadPost, (ctx) => {
    store.deletePost(ctx.post);
    ctx.res.json({ deleted: true });
  });

  router.post('/api/v1/posts/:id/votes', auth, loadPost, (ctx) => {
    const voter = store.voterByEmail(ctx.workspace.id, ctx.body.email, ctx.body.name);
    if (ctx.post.merged_into) throw new HttpError(422, 'Post was merged.');
    const added = store.addVote(ctx.post.id, voter.id);
    const post = store.getPost(ctx.workspace.id, ctx.post.id);
    ctx.res.json({ added, votes: post.vote_count }, added ? 201 : 200);
  });

  router.post('/api/v1/posts/:id/comments', auth, loadPost, (ctx) => {
    const voter = ctx.body.email ? store.voterByEmail(ctx.workspace.id, ctx.body.email, ctx.body.name) : null;
    store.addComment(ctx.post, { voter, body: ctx.body.body });
    ctx.res.json({ ok: true }, 201);
  });

  router.get('/api/v1/changelog', auth, (ctx) => {
    ctx.res.json({ entries: store.listChangelog(ctx.workspace.id).map((e) => ({ id: e.id, title: e.title, body: e.body, tag: e.tag, published_at: e.published_at })) });
  });

  router.post('/api/v1/changelog', auth, (ctx) => {
    const entry = store.saveChangelog(ctx.workspace.id, { title: ctx.body.title, body: ctx.body.body, tag: ctx.body.tag, publish: ctx.body.publish !== false });
    ctx.res.json({ entry }, 201);
  });
}
