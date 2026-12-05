# Market research and positioning

Research date: 5 December 2026. Competitor prices are list prices taken from public comparison pages and should be rechecked before publishing claims.

## The problem

Every SaaS company collects feature requests. Most start with a spreadsheet or a Slack channel, then outgrow it once they have a few hundred customers. They need three things: a place for customers to vote, a public roadmap that shows momentum, and a changelog that announces what shipped. Closing the loop (telling voters when their idea ships) is the part customers remember.

## Why this niche

1. **Proven willingness to pay.** Canny, the category leader, charges $79 per month (annual) for 100 tracked users and scales to about $529 per month at 1,000 tracked users and $1,079 per month at 5,000. Anyone who posts, votes or comments counts as a tracked user, so the bill rises as the board succeeds. ([Featurebase: Canny pricing 2026](https://www.featurebase.app/blog/canny-pricing))
2. **Visible pain about that pricing.** A whole genre of "Canny alternatives" articles exists, written by competitors who win on price. ([Featurebase list](https://www.featurebase.app/blog/canny-alternatives), [Sleekplan market map](https://sleekplan.com/blog/canny-io-alternatives-in-2026-market-map-pricing-tradeoffs-and-the-best-alternative-to-canny-io-2425), [Frill](https://frill.co/blog/canny-alternatives), [UserJot](https://userjot.com/compare/canny-alternative), [ProductLift](https://www.productlift.dev/compare/canny-alternatives/))
3. **Small-team friendly.** Several of those competitors are run by one to five people, which shows a solo founder can sell and support this kind of product.
4. **Low support burden.** The product is self-serve, has no integrations that break weekly, and has no regulated data.
5. **Recurring revenue with low churn.** Once a public board has customer votes, switching away is painful.

## Competitors

| Product | Entry paid price | Model | Notes |
| --- | --- | --- | --- |
| Canny | $79/mo (annual), 100 tracked users | Per tracked user | Market leader, expensive at scale, custom domain and changelog email are paywalled |
| Sleekplan | about $13/mo Starter, $38/mo Business | Flat, unlimited end users | Closest flat-price rival, SaaS only |
| Featurebase | Free tier plus paid seats | Per seat | Bundles help desk and surveys, broader and heavier |
| Frill, Upvoty, UserJot, ProductLift | $15 to $50/mo range | Mostly flat | Crowded low end, all hosted only |
| Productboard, Airfocus | $20+/seat/mo | Per seat | Product-management suites, overkill for small teams |

## Positioning

**"The flat-priced, self-hostable Canny alternative."**

Signalboard's wedge is the combination nobody else offers together:

- **Flat price, unlimited end users** (like Sleekplan, unlike Canny).
- **Self-hosted license**: a single Docker container and a SQLite file. This appeals to privacy-conscious European companies, agencies hosting boards for clients, and developer-tool companies whose customers expect self-hosting. Hosted-only competitors cannot match this.
- **Simple and fast**: server-rendered, no JavaScript framework, loads instantly inside the widget.

## Target customers

1. **Primary:** B2B SaaS companies with 100 to 5,000 active customers, 2 to 50 employees, currently on a spreadsheet, a Trello board, or a Canny bill they resent.
2. **Secondary:** Developer-tool and open-source companies that want a self-hosted board.
3. **Tertiary:** Agencies that run feedback boards for several client products (a Business plan per client, or one self-hosted install).

## Risks and mitigations

- **Crowded low end.** Mitigation: lead with self-hosting and the "never pay per voter" message, and target Canny customers at renewal time.
- **Feature expectations** (Jira or Linear sync, SSO, AI summaries). Mitigation: the REST API covers integrations through Zapier or Make today, and these are clear roadmap items for the Business tier.
- **Name.** "Signalboard" should be checked for trademark conflicts and domain availability before launch.
