/**
 * Every workspace has every feature. There are no paid plans or usage limits.
 * Limits use Infinity for "unlimited".
 */
export const PLAN = {
  id: 'free',
  name: 'Free',
  priceMonthly: 0,
  boards: Infinity,
  admins: Infinity,
  branding: false,
  emailNotifications: true,
  csvExport: true,
  api: true,
  identify: true,
  privateBoard: true,
};

// Kept so existing workspaces and the optional Stripe webhook can still store a plan name.
export const PLANS = {
  free: PLAN,
  pro: { ...PLAN, id: 'pro', name: 'Pro' },
  business: { ...PLAN, id: 'business', name: 'Business' },
};

export const SELF_HOSTED_PLAN = { ...PLAN, id: 'self-hosted', name: 'Self-hosted' };

export const STATUSES = [
  { id: 'open', label: 'Open', color: '#64748b' },
  { id: 'under_review', label: 'Under review', color: '#0ea5e9' },
  { id: 'planned', label: 'Planned', color: '#8b5cf6' },
  { id: 'in_progress', label: 'In progress', color: '#f59e0b' },
  { id: 'done', label: 'Shipped', color: '#10b981' },
  { id: 'closed', label: 'Closed', color: '#94a3b8' },
];
export const STATUS_IDS = STATUSES.map((s) => s.id);
export const ROADMAP_STATUSES = ['planned', 'in_progress', 'done'];
export const statusInfo = (id) => STATUSES.find((s) => s.id === id) || STATUSES[0];

export const CHANGELOG_TAGS = ['new', 'improved', 'fixed'];

export function planFor() {
  return PLAN;
}

export function canUse(_workspace, _config, feature) {
  return Boolean(PLAN[feature]);
}
