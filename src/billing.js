import crypto from 'node:crypto';
import { HttpError } from './http.js';
import { safeEqual } from './security.js';

/**
 * Stripe integration without the SDK: Checkout for upgrades, the Billing Portal for changes,
 * and a signature-verified webhook that keeps workspace plans in sync.
 */

export function billingEnabled(config) {
  // Optional and off by default. Features are never gated on a plan.
  return Boolean(config.stripe.secretKey && config.stripe.prices.pro);
}

function formEncode(obj, prefix = '', out = new URLSearchParams()) {
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined || value === null) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (typeof value === 'object') formEncode(value, name, out);
    else out.append(name, String(value));
  }
  return out;
}

async function stripeRequest(config, path, params, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(`https://api.stripe.com/v1/${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.stripe.secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: formEncode(params).toString(),
  });
  const data = await res.json();
  if (!res.ok) throw new HttpError(502, `Stripe error: ${data?.error?.message || res.status}`);
  return data;
}

export async function createCheckoutSession(config, workspace, user, plan, fetchImpl) {
  const price = config.stripe.prices[plan];
  if (!price) throw new HttpError(422, 'That plan is not available for purchase.');
  const params = {
    mode: 'subscription',
    'line_items[0][price]': price,
    'line_items[0][quantity]': 1,
    client_reference_id: String(workspace.id),
    'metadata[plan]': plan,
    'metadata[workspace_id]': String(workspace.id),
    'subscription_data[metadata][plan]': plan,
    'subscription_data[metadata][workspace_id]': String(workspace.id),
    allow_promotion_codes: 'true',
    success_url: `${config.baseUrl}/app/${workspace.slug}/settings?billing=success`,
    cancel_url: `${config.baseUrl}/app/${workspace.slug}/settings?billing=cancelled`,
  };
  if (workspace.stripe_customer_id) params.customer = workspace.stripe_customer_id;
  else params.customer_email = user.email;
  return stripeRequest(config, 'checkout/sessions', params, fetchImpl);
}

export async function createPortalSession(config, workspace, fetchImpl) {
  if (!workspace.stripe_customer_id) throw new HttpError(422, 'This workspace has no billing account yet.');
  return stripeRequest(
    config,
    'billing_portal/sessions',
    { customer: workspace.stripe_customer_id, return_url: `${config.baseUrl}/app/${workspace.slug}/settings` },
    fetchImpl,
  );
}

/** Verify a Stripe-Signature header (scheme v1) against the raw request body. */
export function verifyStripeSignature(payload, header, secret, toleranceSec = 300, now = Date.now()) {
  if (!header || !secret) return false;
  const parts = Object.create(null);
  const signatures = [];
  for (const item of String(header).split(',')) {
    const [k, v] = item.split('=');
    if (k === 'v1') signatures.push(v);
    else parts[k] = v;
  }
  const t = Number(parts.t);
  if (!t || !signatures.length) return false;
  if (Math.abs(now / 1000 - t) > toleranceSec) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex');
  return signatures.some((sig) => safeEqual(sig, expected));
}

export function signStripePayload(payload, secret, t = Math.floor(Date.now() / 1000)) {
  const sig = crypto.createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex');
  return `t=${t},v1=${sig}`;
}

const ACTIVE = new Set(['active', 'trialing', 'past_due']);

/** Apply a verified Stripe event to the store. Returns a short description for logs/tests. */
export function handleStripeEvent(store, event) {
  const obj = event?.data?.object || {};
  switch (event.type) {
    case 'checkout.session.completed': {
      const workspaceId = Number(obj.client_reference_id || obj.metadata?.workspace_id);
      const plan = obj.metadata?.plan;
      if (!workspaceId || !store.getWorkspace(workspaceId) || !['pro', 'business'].includes(plan)) return 'ignored';
      store.setPlan(workspaceId, plan, { customerId: obj.customer, subscriptionId: obj.subscription });
      return `upgraded:${workspaceId}:${plan}`;
    }
    case 'customer.subscription.updated':
    case 'customer.subscription.created': {
      const ws = store.findWorkspaceByStripe({ customerId: obj.customer, subscriptionId: obj.id }) ||
        (obj.metadata?.workspace_id ? store.getWorkspace(Number(obj.metadata.workspace_id)) : null);
      if (!ws) return 'ignored';
      const plan = ACTIVE.has(obj.status) ? obj.metadata?.plan || ws.plan : 'free';
      store.setPlan(ws.id, ['pro', 'business', 'free'].includes(plan) ? plan : ws.plan, { customerId: obj.customer, subscriptionId: obj.id });
      return `updated:${ws.id}:${plan}`;
    }
    case 'customer.subscription.deleted': {
      const ws = store.findWorkspaceByStripe({ customerId: obj.customer, subscriptionId: obj.id });
      if (!ws) return 'ignored';
      store.setPlan(ws.id, 'free');
      return `cancelled:${ws.id}`;
    }
    default:
      return 'ignored';
  }
}
