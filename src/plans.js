/**
 * Plan catalogue. Pricing is flat per workspace: end users (voters) are always unlimited.
 * Limits use Infinity for "unlimited".
 */
export const PLANS = {
  free: {
    id: 'free',
    name: 'Free',
    priceMonthly: 0,
    boards: 1,
    admins: 1,
    branding: true,
    emailNotifications: false,
    csvExport: false,
    api: false,
    identify: false,
    privateBoard: false,
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    priceMonthly: 19,
    boards: Infinity,
    admins: 3,
    branding: false,
    emailNotifications: true,
    csvExport: true,
    api: false,
    identify: false,
    privateBoard: true,
  },
  business: {
    id: 'business',
    name: 'Business',
    priceMonthly: 49,
    boards: Infinity,
    admins: Infinity,
    branding: false,
    emailNotifications: true,
    csvExport: true,
    api: true,
    identify: true,
    privateBoard: true,
  },
};

export const SELF_HOSTED_PLAN = { ...PLANS.business, id: 'self-hosted', name: 'Self-hosted' };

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

export function planFor(workspace, config) {
  if (config?.selfHosted) return SELF_HOSTED_PLAN;
  return PLANS[workspace?.plan] || PLANS.free;
}

export function canUse(workspace, config, feature) {
  return Boolean(planFor(workspace, config)[feature]);
}
