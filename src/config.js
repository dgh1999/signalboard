import crypto from 'node:crypto';

/**
 * Build runtime configuration from environment variables.
 * Every value can be overridden in tests by passing an object to loadConfig().
 */
export function loadConfig(overrides = {}) {
  const env = process.env;
  const baseUrl = (overrides.baseUrl ?? env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
  const cfg = {
    port: Number(env.PORT || 3000),
    host: env.HOST || '0.0.0.0',
    baseUrl,
    secure: baseUrl.startsWith('https://'),
    databasePath: env.DATABASE_PATH || './data/signalboard.db',
    // Used to sign CSRF tokens for visitors. Must be stable across restarts in production.
    appSecret: env.APP_SECRET || '',
    // When true every workspace gets every feature (self-hosted license).
    selfHosted: env.SELF_HOSTED === '1' || env.SELF_HOSTED === 'true',
    // Disable public signups on self-hosted installs after the first account exists.
    allowSignup: env.ALLOW_SIGNUP !== '0',
    mail: {
      transport: env.MAIL_TRANSPORT || 'log', // log | resend | none
      from: env.MAIL_FROM || 'Signalboard <no-reply@example.com>',
      resendApiKey: env.RESEND_API_KEY || '',
    },
    stripe: {
      secretKey: env.STRIPE_SECRET_KEY || '',
      webhookSecret: env.STRIPE_WEBHOOK_SECRET || '',
      prices: {
        pro: env.STRIPE_PRICE_PRO || '',
        business: env.STRIPE_PRICE_BUSINESS || '',
      },
    },
    ...overrides,
  };
  if (!cfg.appSecret) {
    if (env.NODE_ENV === 'production') {
      throw new Error('APP_SECRET must be set in production (e.g. `openssl rand -hex 32`).');
    }
    cfg.appSecret = crypto.randomBytes(32).toString('hex');
  }
  return cfg;
}
