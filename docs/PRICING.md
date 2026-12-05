# Pricing plan

Principle: **charge per workspace, never per end user.** Feedback volume is the thing customers want more of, so it must never raise their bill.

| | Free | Pro | Business | Self-hosted |
| --- | --- | --- | --- | --- |
| Price | $0 | **$19/mo** or $190/yr | **$49/mo** or $490/yr | **$249 one-time** (includes 1 year of updates; renewal $99/yr optional) |
| End users, votes, comments | Unlimited | Unlimited | Unlimited | Unlimited |
| Boards | 1 | Unlimited | Unlimited | Unlimited |
| Admins | 1 | 3 | Unlimited | Unlimited |
| Roadmap, changelog, widget, RSS | Yes | Yes | Yes | Yes |
| Email voters on status change | | Yes | Yes | Yes |
| Private boards | | Yes | Yes | Yes |
| Remove "Powered by" branding | | Yes | Yes | Yes |
| CSV export | | Yes | Yes | Yes |
| REST API and API keys | | | Yes | Yes |
| Signed user identification | | | Yes | Yes |
| Support | Community | Email | Priority email | Email (1 year) |

These limits are enforced in code in `src/plans.js`, so changing a number there changes the product.

## Why these numbers

- **$19 Pro** undercuts Canny's $79 entry by 75% and matches the flat-price indie tools, so price is never the reason to pick a competitor.
- **$49 Business** captures teams that need the API and identification. At 1,000 active customers the same team would pay about $529 per month on Canny.
- **$249 self-hosted** is an impulse purchase for an engineering team and earns cash up front. A yearly update renewal turns it into recurring revenue.

## Revenue model (illustrative, not a forecast)

| Paying customers | Mix (Pro / Business) | MRR |
| --- | --- | --- |
| 50 | 40 / 10 | $1,250 |
| 200 | 150 / 50 | $5,300 |
| 500 | 350 / 150 | $14,000 |

Plus self-hosted licenses as one-off revenue. Hosting cost for the SaaS is roughly $5 to $20 per month at these sizes, so gross margin stays above 95% after Stripe fees.

## Setting it up in Stripe

1. Create two products, Signalboard Pro and Signalboard Business, each with a monthly recurring price (add yearly prices later).
2. Put the price IDs in `STRIPE_PRICE_PRO` and `STRIPE_PRICE_BUSINESS`.
3. Add a webhook endpoint at `https://<your-domain>/billing/webhook` for `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated` and `customer.subscription.deleted`, and put its signing secret in `STRIPE_WEBHOOK_SECRET`.
4. Enable the Customer Portal in Stripe so customers can change plans and cancel.
5. Sell self-hosted licenses through a Stripe Payment Link (or Lemon Squeezy / Paddle for automatic EU VAT handling), and deliver the Docker image or repository access by email.
