# Launch and sales plan

A practical plan for one person. Nothing here has been done yet, because every step needs an account, money or public posting.

## Before launch (week 1)

1. Check the name: trademark search and domain (e.g. signalboard.app or getsignalboard.com). Rename in `src/views` if needed.
2. Deploy to a $5 VPS (see DEPLOY.md), set up Resend for email and Stripe in test mode, then live mode.
3. Use Signalboard for Signalboard: create a public board at `/b/signalboard` and seed it with the roadmap items below.
4. Write a short "Signalboard vs Canny" comparison page and a self-hosting guide page. These rank well and convert.

## Launch (weeks 2 to 3)

- **Product Hunt** launch on a Tuesday to Thursday, using the first comment in LANDING_COPY.md.
- **Hacker News** "Show HN: Signalboard, a self-hostable feedback board with flat pricing". The self-hosting angle and zero-dependency Node build are what HN responds to.
- **Communities:** Indie Hackers, r/SaaS, r/selfhosted (lead with the self-hosted license), r/startups.
- **Directories:** AlternativeTo (as a Canny alternative), SaaSHub, G2 and Capterra free listings, awesome-selfhosted (needs an open-source edition, so treat it as a later decision).

## Ongoing acquisition

1. **Comparison SEO:** "Canny alternative", "Canny pricing", "self-hosted feedback board", "public roadmap tool". Competitors prove these terms convert.
2. **Renewal-timed outreach:** companies with a public Canny board are easy to find (`*.canny.io`). Personal, non-spammy notes that offer a free migration are the highest-intent channel. Build a CSV importer before doing this (roadmap item 1).
3. **"Powered by Signalboard"** on free boards is a built-in referral loop.
4. **Agencies:** offer a discounted Business plan per client workspace.

## Roadmap for the next releases (ranked by sales impact)

1. Importer from Canny / CSV (removes the biggest switching barrier).
2. Custom domains per workspace (feedback.customer.com).
3. Slack and Discord notifications for new posts.
4. Linear / Jira / GitHub issue linking.
5. Weekly digest email to admins.
6. AI summary of feedback themes (Business tier).
7. SSO (SAML / Google Workspace) for Business.

## Metrics to track

Weekly signups, activation (a workspace that receives its first 5 external votes), free-to-paid conversion (aim for 3 to 5%), MRR, churn, and self-hosted licenses sold.
