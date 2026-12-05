import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router, HttpError, readBody, parseCookies, createResponder } from './http.js';
import { Store } from './store.js';
import { RateLimiter, hmac, safeEqual, randomToken } from './security.js';
import { errorPage } from './views/layout.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerPublicRoutes } from './routes/public.js';
import { registerApiRoutes } from './routes/api.js';
import { verifyStripeSignature, handleStripeEvent } from './billing.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const STATIC_FILES = {
  '/static/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/static/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/widget.js': ['widget.js', 'text/javascript; charset=utf-8'],
};

import { SESSION_COOKIE, VISITOR_COOKIE } from './constants.js';
export { SESSION_COOKIE, VISITOR_COOKIE };

/**
 * Create the request handler. Everything that touches the outside world (database, fetch, clock)
 * is injected so tests can run the full stack in-process.
 */
export function createApp({ db, config, fetchImpl = globalThis.fetch, logger = console }) {
  const store = new Store(db, config);
  const router = new Router();
  const limits = {
    auth: new RateLimiter({ limit: 10, windowMs: 60_000 }),
    publicWrite: new RateLimiter({ limit: 30, windowMs: 60_000 }),
    api: new RateLimiter({ limit: 120, windowMs: 60_000 }),
  };
  const staticCache = new Map();

  const helpers = {
    store,
    config,
    fetchImpl,
    logger,
    limits,

    /** Throw unless the current request is within the limiter's budget. */
    rateLimit(ctx, limiter, key = ctx.ip) {
      if (!limiter.check(key)) throw new HttpError(429, 'Too many requests. Please slow down and try again in a minute.');
    },

    requireUser(ctx) {
      if (!ctx.user) {
        const next = encodeURIComponent(ctx.url.pathname + ctx.url.search);
        throw new HttpError(302, 'Login required', { location: `/login?next=${next}` });
      }
      return ctx.user;
    },

    /** CSRF check for logged-in admin actions (session-bound token). */
    requireCsrf(ctx) {
      const token = ctx.body._csrf || ctx.req.headers['x-csrf-token'];
      if (!ctx.csrf || !token || !safeEqual(token, ctx.csrf)) throw new HttpError(403, 'Your session expired. Reload the page and try again.');
    },

    /** CSRF check for public board actions (token bound to the visitor cookie). */
    requirePublicCsrf(ctx) {
      const token = ctx.body._csrf || ctx.req.headers['x-csrf-token'];
      if (!token || !ctx.visitorId || !safeEqual(token, ctx.publicCsrf)) {
        throw new HttpError(403, 'This form expired. Reload the page and try again.');
      }
    },

    /** Ensure a visitor cookie exists so anonymous votes stick to this browser. */
    ensureVisitor(ctx) {
      if (!ctx.visitorId) {
        ctx.visitorId = randomToken(18);
        ctx.res.setCookie(VISITOR_COOKIE, ctx.visitorId, {
          maxAge: 2 * 365 * 24 * 3600,
          secure: config.secure,
          sameSite: config.secure ? 'None' : 'Lax',
        });
      }
      ctx.publicCsrf = hmac(config.appSecret, `visitor:${ctx.visitorId}`);
      return ctx.visitorId;
    },

    wantsJson(ctx) {
      return (ctx.req.headers.accept || '').includes('application/json');
    },

    back(ctx, fallback) {
      const ref = ctx.req.headers.referer;
      if (ref) {
        try {
          const u = new URL(ref);
          if (u.host === ctx.req.headers.host) return u.pathname + u.search;
        } catch {
          /* ignore */
        }
      }
      return fallback;
    },

    /** Redirect to a path with a flash message in the query string. */
    redirectWith(ctx, to, { notice, error } = {}) {
      const u = new URL(to, 'http://x');
      u.searchParams.delete('notice');
      u.searchParams.delete('error');
      if (notice) u.searchParams.set('notice', notice);
      if (error) u.searchParams.set('error', error);
      ctx.res.redirect(u.pathname + u.search);
    },
  };

  registerAuthRoutes(router, helpers);
  registerAdminRoutes(router, helpers);
  registerPublicRoutes(router, helpers);
  registerApiRoutes(router, helpers);

  router.get('/healthz', (ctx) => {
    db.prepare('SELECT 1').get();
    ctx.res.json({ ok: true });
  });

  router.post('/billing/webhook', (ctx) => {
    const sig = ctx.req.headers['stripe-signature'];
    if (!verifyStripeSignature(ctx.req.rawBody || '', sig, config.stripe.webhookSecret)) {
      throw new HttpError(400, 'Invalid signature');
    }
    const result = handleStripeEvent(store, ctx.body);
    logger.log(`[billing] ${ctx.body.type} -> ${result}`);
    ctx.res.json({ received: true, result });
  });

  function serveStatic(ctx) {
    const entry = STATIC_FILES[ctx.url.pathname];
    if (!entry) return false;
    let body = staticCache.get(entry[0]);
    if (!body) {
      body = fs.readFileSync(path.join(PUBLIC_DIR, entry[0]));
      staticCache.set(entry[0], body);
    }
    const headers = { 'Cache-Control': 'public, max-age=3600' };
    if (ctx.url.pathname === '/widget.js') headers['Access-Control-Allow-Origin'] = '*';
    ctx.res.text(body, 200, entry[1], headers);
    return true;
  }

  function securityHeaders(res, pathname, embed) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    const framable = pathname.startsWith('/b/') && embed;
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; form-action 'self'; base-uri 'none'; frame-ancestors ${framable ? '*' : "'none'"}`,
    );
    if (!framable) res.setHeader('X-Frame-Options', 'DENY');
  }

  return async function handle(req, res) {
    const responder = createResponder(res);
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      res.writeHead(400).end('Bad request');
      return;
    }
    const cookies = parseCookies(req.headers.cookie);
    const ctx = {
      req,
      res: responder,
      url,
      query: url.searchParams,
      params: {},
      body: {},
      cookies,
      config,
      store,
      ip: (config.trustProxy ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '') || req.socket?.remoteAddress || 'unknown',
      embed: url.searchParams.get('embed') === '1',
      visitorId: cookies[VISITOR_COOKIE] || null,
      user: null,
      csrf: null,
    };
    if (ctx.visitorId) ctx.publicCsrf = hmac(config.appSecret, `visitor:${ctx.visitorId}`);
    securityHeaders(res, url.pathname, ctx.embed);

    try {
      if ((req.method === 'GET' || req.method === 'HEAD') && serveStatic(ctx)) return;
      const session = store.getSession(cookies[SESSION_COOKIE]);
      if (session) {
        ctx.user = session.user;
        ctx.csrf = session.csrf;
      }
      const match = router.match(req.method, url.pathname);
      if (!match) throw new HttpError(404, 'We could not find that page.');
      if (match.methodNotAllowed) throw new HttpError(405, 'Method not allowed.');
      ctx.params = match.params;
      ctx.body = await readBody(req);
      for (const handler of match.route.handlers) {
        await handler(ctx);
        if (res.headersSent) break;
      }
      if (!res.headersSent) throw new HttpError(500, 'No response');
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      if (status === 302 && err.extra?.location) {
        responder.redirect(err.extra.location, 302);
        return;
      }
      if (status >= 500) logger.error(err);
      const message = status >= 500 ? 'An unexpected error occurred.' : err.message;
      if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/billing/') || helpers.wantsJson(ctx)) {
        responder.json({ error: message }, status);
      } else {
        responder.html(errorPage(ctx, status, message), status);
      }
    }
  };
}
