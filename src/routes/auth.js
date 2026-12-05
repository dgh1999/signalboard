import { HttpError } from '../http.js';
import { SESSION_COOKIE } from '../constants.js';
import { signupPage, loginPage, forgotPage, resetPage } from '../views/auth.js';
import { landingPage, pricingPage } from '../views/marketing.js';

function safeNext(next) {
  return typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : '/app';
}

export function registerAuthRoutes(router, h) {
  const { store, config } = h;

  const startSession = (ctx, userId) => {
    const { token } = store.createSession(userId);
    ctx.res.setCookie(SESSION_COOKIE, token, { maxAge: 30 * 24 * 3600, secure: config.secure, sameSite: 'Lax' });
  };

  router.get('/', (ctx) => ctx.res.html(landingPage(ctx)));
  router.get('/pricing', (ctx) => ctx.res.html(pricingPage(ctx)));

  const signupAllowed = () => config.allowSignup || store.userCount() === 0;

  router.get('/signup', (ctx) => {
    if (ctx.user) return ctx.res.redirect('/app');
    if (!signupAllowed()) throw new HttpError(403, 'Signups are disabled on this server.');
    ctx.res.html(signupPage(ctx));
  });

  router.post('/signup', async (ctx) => {
    h.rateLimit(ctx, h.limits.auth, `auth:${ctx.ip}`);
    if (!signupAllowed()) throw new HttpError(403, 'Signups are disabled on this server.');
    const { name, email, password, workspace } = ctx.body;
    try {
      const user = await store.createUser({ name, email, password });
      let ws = null;
      if (workspace && String(workspace).trim()) {
        try {
          ws = store.createWorkspace({ name: workspace, ownerId: user.id });
        } catch (err) {
          if (!(err instanceof HttpError)) throw err;
          // Slug taken or invalid: fall back to a suffixed slug so signup never fails on this.
          ws = store.createWorkspace({ name: workspace, slug: `${workspace}-${user.id}`, ownerId: user.id });
        }
      }
      startSession(ctx, user.id);
      ctx.res.redirect(ws ? `/app/${ws.slug}?notice=${encodeURIComponent('Your board is live. Share the public link to start collecting feedback.')}` : '/app');
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      ctx.res.html(signupPage(ctx, { error: err.message, values: { name, email, workspace } }), err.status);
    }
  });

  router.get('/login', (ctx) => {
    if (ctx.user) return ctx.res.redirect('/app');
    ctx.res.html(loginPage(ctx, { values: { next: ctx.query.get('next') || '' } }));
  });

  router.post('/login', async (ctx) => {
    h.rateLimit(ctx, h.limits.auth, `auth:${ctx.ip}`);
    const { email, password, next } = ctx.body;
    const user = await store.authenticate(email, password);
    if (!user) {
      ctx.res.html(loginPage(ctx, { error: 'Email or password is incorrect.', values: { email, next } }), 401);
      return;
    }
    startSession(ctx, user.id);
    ctx.res.redirect(safeNext(next));
  });

  router.post('/logout', (ctx) => {
    if (ctx.user) h.requireCsrf(ctx);
    store.deleteSession(ctx.cookies[SESSION_COOKIE]);
    ctx.res.clearCookie(SESSION_COOKIE, { secure: config.secure });
    ctx.res.redirect('/');
  });

  router.get('/forgot', (ctx) => ctx.res.html(forgotPage(ctx)));
  router.post('/forgot', (ctx) => {
    h.rateLimit(ctx, h.limits.auth, `auth:${ctx.ip}`);
    store.createPasswordReset(ctx.body.email);
    ctx.res.html(forgotPage(ctx, { sent: true }));
  });

  router.get('/reset/:token', (ctx) => ctx.res.html(resetPage(ctx, { token: ctx.params.token })));
  router.post('/reset/:token', async (ctx) => {
    h.rateLimit(ctx, h.limits.auth, `auth:${ctx.ip}`);
    try {
      const user = await store.consumePasswordReset(ctx.params.token, ctx.body.password);
      startSession(ctx, user.id);
      ctx.res.redirect('/app?notice=Password%20updated');
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      ctx.res.html(resetPage(ctx, { token: ctx.params.token, error: err.message }), err.status);
    }
  });

}
