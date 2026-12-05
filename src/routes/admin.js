import { HttpError } from '../http.js';
import { planFor } from '../plans.js';
import { billingEnabled, createCheckoutSession, createPortalSession } from '../billing.js';
import {
  workspacesPage,
  dashboardPage,
  adminPostPage,
  boardsPage,
  changelogAdminPage,
  settingsPage,
} from '../views/admin.js';

export function registerAdminRoutes(router, h) {
  const { store, config } = h;

  /** Load the workspace from :ws and make sure the current user is a member. */
  const loadWs = (ctx) => {
    h.requireUser(ctx);
    const ws = store.getWorkspaceBySlug(ctx.params.ws);
    const membership = ws && store.membership(ws.id, ctx.user.id);
    if (!membership) throw new HttpError(404, 'Workspace not found.');
    ctx.workspace = ws;
    ctx.membership = membership;
    ctx.plan = planFor(ws, config);
  };
  const post = (ctx) => (ctx.req.method === 'POST' ? h.requireCsrf(ctx) : undefined);
  const requireOwner = (ctx) => {
    if (ctx.membership.role !== 'owner') throw new HttpError(403, 'Only the workspace owner can do that.');
  };
  const loadPost = (ctx) => {
    const p = store.getPost(ctx.workspace.id, ctx.params.id);
    if (!p) throw new HttpError(404, 'Post not found.');
    ctx.post = p;
  };
  /** Run a mutation and turn validation errors into a flash message on the given page. */
  const attempt = async (ctx, fn, back) => {
    try {
      await fn();
    } catch (err) {
      if (!(err instanceof HttpError) || err.status >= 500 || err.status === 403) throw err;
      h.redirectWith(ctx, back, { error: err.message });
    }
  };

  router.get('/app', (ctx) => {
    h.requireUser(ctx);
    const workspaces = store.listWorkspacesForUser(ctx.user.id);
    if (workspaces.length === 1 && !ctx.query.get('all') && !ctx.query.get('error')) {
      const qs = ctx.url.search;
      return ctx.res.redirect(`/app/${workspaces[0].slug}${qs}`);
    }
    ctx.res.html(workspacesPage(ctx, { workspaces }));
  });

  router.post('/app', async (ctx) => {
    h.requireUser(ctx);
    h.requireCsrf(ctx);
    await attempt(
      ctx,
      () => {
        const ws = store.createWorkspace({ name: ctx.body.name, slug: ctx.body.slug, ownerId: ctx.user.id });
        ctx.res.redirect(`/app/${ws.slug}?notice=Workspace%20created`);
      },
      '/app?all=1',
    );
  });

  router.get('/app/:ws', loadWs, (ctx) => {
    const ws = ctx.workspace;
    const boards = store.listBoards(ws.id);
    const filters = {
      status: ctx.query.get('status') || '',
      q: ctx.query.get('q') || '',
      board: ctx.query.get('board') || '',
      sort: ctx.query.get('sort') || 'top',
    };
    const board = filters.board ? boards.find((b) => b.slug === filters.board) : null;
    const { posts, total } = store.listPosts({ workspaceId: ws.id, boardId: board?.id, status: filters.status, q: filters.q, sort: filters.sort, limit: 200 });
    ctx.res.html(dashboardPage(ctx, { workspace: ws, stats: store.stats(ws.id), posts, total, boards, filters, plan: ctx.plan }));
  });

  router.get('/app/:ws/export.csv', loadWs, (ctx) => {
    if (!ctx.plan.csvExport) throw new HttpError(402, 'CSV export is available on Pro and Business.');
    ctx.res.text(store.exportCsv(ctx.workspace.id), 200, 'text/csv; charset=utf-8', {
      'Content-Disposition': `attachment; filename="${ctx.workspace.slug}-feedback.csv"`,
    });
  });

  // ---------------------------------------------------------------- posts

  router.get('/app/:ws/posts/:id', loadWs, loadPost, (ctx) => {
    const ws = ctx.workspace;
    const p = ctx.post;
    const mergeCandidates = store
      .listPosts({ workspaceId: ws.id, sort: 'top', limit: 200 })
      .posts.filter((x) => x.id !== p.id);
    ctx.res.html(
      adminPostPage(ctx, {
        workspace: ws,
        post: p,
        comments: store.listComments(p.id),
        voters: store.listVoters(p.id),
        boards: store.listBoards(ws.id),
        mergeCandidates,
      }),
    );
  });

  const postBack = (ctx) => `/app/${ctx.workspace.slug}/posts/${ctx.post.id}`;

  router.post('/app/:ws/posts/:id/status', loadWs, post, loadPost, async (ctx) => {
    await attempt(
      ctx,
      () => {
        store.updatePostStatus(ctx.workspace, ctx.post, ctx.body.status);
        h.redirectWith(ctx, h.back(ctx, postBack(ctx)), { notice: 'Status updated' });
      },
      postBack(ctx),
    );
  });

  router.post('/app/:ws/posts/:id/edit', loadWs, post, loadPost, async (ctx) => {
    await attempt(
      ctx,
      () => {
        store.updatePost(ctx.post, { title: ctx.body.title, body: ctx.body.body, boardId: ctx.body.board_id });
        h.redirectWith(ctx, postBack(ctx), { notice: 'Post saved' });
      },
      postBack(ctx),
    );
  });

  router.post('/app/:ws/posts/:id/pin', loadWs, post, loadPost, (ctx) => {
    store.setPinned(ctx.post, ctx.body.pinned === '1');
    h.redirectWith(ctx, postBack(ctx), { notice: ctx.body.pinned === '1' ? 'Pinned' : 'Unpinned' });
  });

  router.post('/app/:ws/posts/:id/merge', loadWs, post, loadPost, async (ctx) => {
    await attempt(
      ctx,
      () => {
        const target = store.mergePost(ctx.workspace.id, ctx.post.id, Number(ctx.body.target_id));
        h.redirectWith(ctx, `/app/${ctx.workspace.slug}/posts/${target.id}`, { notice: 'Merged. Votes were combined.' });
      },
      postBack(ctx),
    );
  });

  router.post('/app/:ws/posts/:id/delete', loadWs, post, loadPost, (ctx) => {
    store.deletePost(ctx.post);
    h.redirectWith(ctx, `/app/${ctx.workspace.slug}`, { notice: 'Post deleted' });
  });

  router.post('/app/:ws/posts/:id/comments', loadWs, post, loadPost, async (ctx) => {
    await attempt(
      ctx,
      () => {
        store.addComment(ctx.post, { user: ctx.user, body: ctx.body.body, official: true });
        h.redirectWith(ctx, postBack(ctx), { notice: 'Reply posted' });
      },
      postBack(ctx),
    );
  });

  router.post('/app/:ws/posts/:id/comments/:cid/delete', loadWs, post, loadPost, (ctx) => {
    store.deleteComment(ctx.post, ctx.params.cid);
    h.redirectWith(ctx, postBack(ctx), { notice: 'Comment deleted' });
  });

  // --------------------------------------------------------------- boards

  router.get('/app/:ws/boards', loadWs, (ctx) => {
    ctx.res.html(boardsPage(ctx, { workspace: ctx.workspace, boards: store.listBoards(ctx.workspace.id), plan: ctx.plan }));
  });

  const boardsBack = (ctx) => `/app/${ctx.workspace.slug}/boards`;

  router.post('/app/:ws/boards', loadWs, post, async (ctx) => {
    await attempt(
      ctx,
      () => {
        store.createBoard(ctx.workspace, ctx.body);
        h.redirectWith(ctx, boardsBack(ctx), { notice: 'Board created' });
      },
      boardsBack(ctx),
    );
  });

  router.post('/app/:ws/boards/:id', loadWs, post, (ctx) => {
    const board = store.getBoardById(ctx.workspace.id, ctx.params.id);
    if (!board) throw new HttpError(404, 'Board not found.');
    store.updateBoard(board, ctx.body);
    h.redirectWith(ctx, boardsBack(ctx), { notice: 'Board saved' });
  });

  router.post('/app/:ws/boards/:id/delete', loadWs, post, async (ctx) => {
    const board = store.getBoardById(ctx.workspace.id, ctx.params.id);
    if (!board) throw new HttpError(404, 'Board not found.');
    await attempt(
      ctx,
      () => {
        store.deleteBoard(board);
        h.redirectWith(ctx, boardsBack(ctx), { notice: 'Board deleted' });
      },
      boardsBack(ctx),
    );
  });

  // ------------------------------------------------------------ changelog

  router.get('/app/:ws/changelog', loadWs, (ctx) => {
    const editId = ctx.query.get('edit');
    const editing = editId ? store.getChangelog(ctx.workspace.id, editId) : null;
    ctx.res.html(changelogAdminPage(ctx, { workspace: ctx.workspace, entries: store.listChangelog(ctx.workspace.id, { publishedOnly: false, limit: 200 }), editing }));
  });

  const clBack = (ctx) => `/app/${ctx.workspace.slug}/changelog`;

  router.post('/app/:ws/changelog', loadWs, post, async (ctx) => {
    await attempt(
      ctx,
      () => {
        store.saveChangelog(ctx.workspace.id, { ...ctx.body, id: undefined, publish: ctx.body.publish === '1' });
        h.redirectWith(ctx, clBack(ctx), { notice: 'Entry saved' });
      },
      clBack(ctx),
    );
  });

  router.post('/app/:ws/changelog/:id', loadWs, post, async (ctx) => {
    await attempt(
      ctx,
      () => {
        store.saveChangelog(ctx.workspace.id, { ...ctx.body, id: ctx.params.id, publish: ctx.body.publish === '1' });
        h.redirectWith(ctx, clBack(ctx), { notice: 'Entry saved' });
      },
      clBack(ctx),
    );
  });

  router.post('/app/:ws/changelog/:id/delete', loadWs, post, (ctx) => {
    store.deleteChangelog(ctx.workspace.id, ctx.params.id);
    h.redirectWith(ctx, clBack(ctx), { notice: 'Entry deleted' });
  });

  // ------------------------------------------------------------- settings

  const renderSettings = (ctx, extra = {}) =>
    ctx.res.html(
      settingsPage(ctx, {
        workspace: ctx.workspace,
        plan: ctx.plan,
        members: store.listMembers(ctx.workspace.id),
        apiKeys: store.listApiKeys(ctx.workspace.id),
        billingEnabled: billingEnabled(config),
        isOwner: ctx.membership.role === 'owner',
        ...extra,
      }),
    );

  router.get('/app/:ws/settings', loadWs, (ctx) => {
    const billing = ctx.query.get('billing');
    if (billing === 'success') ctx.query.set('notice', 'Thanks! Your plan will update in a few seconds.');
    // A freshly created API key is shown exactly once, then its short-lived cookie is cleared.
    const newKey = ctx.cookies.sb_newkey;
    if (newKey) ctx.res.clearCookie('sb_newkey', { secure: config.secure, path: `/app/${ctx.workspace.slug}/settings` });
    renderSettings(ctx, { newKey: newKey && newKey.startsWith('sb_') ? newKey : null });
  });

  const settingsBack = (ctx) => `/app/${ctx.workspace.slug}/settings`;

  router.post('/app/:ws/settings', loadWs, post, async (ctx) => {
    await attempt(
      ctx,
      () => {
        store.updateWorkspace(ctx.workspace, { name: ctx.body.name, accentColor: ctx.body.accent_color, isPublic: ctx.body.is_public === '1' });
        h.redirectWith(ctx, settingsBack(ctx), { notice: 'Settings saved' });
      },
      settingsBack(ctx),
    );
  });

  router.post('/app/:ws/settings/rotate-secret', loadWs, post, requireOwner, (ctx) => {
    store.rotateIdentifySecret(ctx.workspace);
    h.redirectWith(ctx, settingsBack(ctx), { notice: 'Secret rotated. Update your server configuration.' });
  });

  router.post('/app/:ws/members', loadWs, post, requireOwner, async (ctx) => {
    await attempt(
      ctx,
      () => {
        const user = store.addMember(ctx.workspace, ctx.body.email);
        h.redirectWith(ctx, settingsBack(ctx), { notice: `${user.name} was added` });
      },
      settingsBack(ctx),
    );
  });

  router.post('/app/:ws/members/:uid/delete', loadWs, post, requireOwner, async (ctx) => {
    await attempt(
      ctx,
      () => {
        store.removeMember(ctx.workspace, Number(ctx.params.uid));
        h.redirectWith(ctx, settingsBack(ctx), { notice: 'Member removed' });
      },
      settingsBack(ctx),
    );
  });

  router.post('/app/:ws/api-keys', loadWs, post, async (ctx) => {
    await attempt(
      ctx,
      () => {
        const key = store.createApiKey(ctx.workspace, ctx.body.name);
        ctx.res.setCookie('sb_newkey', key, { maxAge: 60, secure: config.secure, path: `/app/${ctx.workspace.slug}/settings` });
        ctx.res.redirect(settingsBack(ctx));
      },
      settingsBack(ctx),
    );
  });

  router.post('/app/:ws/api-keys/:id/delete', loadWs, post, (ctx) => {
    store.revokeApiKey(ctx.workspace.id, ctx.params.id);
    h.redirectWith(ctx, settingsBack(ctx), { notice: 'Key revoked' });
  });

  router.post('/app/:ws/delete', loadWs, post, requireOwner, (ctx) => {
    if (ctx.body.confirm !== ctx.workspace.slug) {
      return h.redirectWith(ctx, settingsBack(ctx), { error: 'Type the workspace URL exactly to confirm deletion.' });
    }
    store.deleteWorkspace(ctx.workspace.id);
    h.redirectWith(ctx, '/app?all=1', { notice: 'Workspace deleted' });
  });

  // -------------------------------------------------------------- billing

  router.post('/app/:ws/billing/checkout', loadWs, post, requireOwner, async (ctx) => {
    if (!billingEnabled(config)) throw new HttpError(404, 'Billing is not configured.');
    const plan = ctx.body.plan === 'business' ? 'business' : 'pro';
    const session = await createCheckoutSession(config, ctx.workspace, ctx.user, plan, h.fetchImpl);
    ctx.res.redirect(session.url);
  });

  router.post('/app/:ws/billing/portal', loadWs, post, requireOwner, async (ctx) => {
    if (!billingEnabled(config)) throw new HttpError(404, 'Billing is not configured.');
    const session = await createPortalSession(config, ctx.workspace, h.fetchImpl);
    ctx.res.redirect(session.url);
  });
}
