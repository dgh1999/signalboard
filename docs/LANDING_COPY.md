# Landing page copy

The live landing page in `src/views/marketing.js` uses this copy. Use it as well for Product Hunt, directory listings and ads.

## Hero

**Eyebrow:** The flat-priced Canny alternative

**Headline:** Know what to build next. Without paying per voter.

**Subhead:** Signalboard gives your product a feedback board, a public roadmap and a changelog in one place. Customers vote, you prioritise, and everyone who asked hears when it ships. Unlimited end users on every plan.

**Primary CTA:** Create your board free
**Secondary CTA:** See pricing
**Reassurance:** No credit card. Live in two minutes. Self-host if you prefer.

## Feature blocks

1. **Feedback boards.** Customers post ideas and upvote what matters. Duplicate detection as they type keeps the board clean, and you can merge duplicates with votes combined.
2. **Public roadmap.** Planned, in progress and shipped columns update automatically from post status. Show momentum without maintaining a separate document.
3. **Changelog.** Announce releases with a clean changelog page and an RSS feed, so customers see the product moving every week.
4. **Close the loop.** When an idea moves to planned or shipped, every voter who left an email gets notified. That is how feedback turns into loyalty.
5. **Widget and API.** Drop one script tag into your app to open the board in a slide-over. Pipe requests from support tools through the REST API.
6. **Yours to own.** A single Node.js process and a SQLite file. Host with us or on your own server, export everything to CSV any time.

## Comparison section: "Why teams switch"

| | Signalboard Pro | Per-tracked-user tools |
| --- | --- | --- |
| 100 active customers | $19/mo | about $79/mo |
| 1,000 active customers | $19/mo | about $529/mo |
| 5,000 active customers | $19/mo | $1,000+/mo |
| Self-hosting | Yes | No |

Footnote: competitor figures are published annual-billing list prices for tracked-user plans as of late 2026. Recheck before publishing.

## Short descriptions

- **Tagline (60 chars):** Feedback boards, roadmap and changelog. Flat price.
- **One-liner:** Signalboard is a self-hostable feedback board, public roadmap and changelog with flat pricing and unlimited end users.
- **Product Hunt first comment:** We built Signalboard after watching our feedback tool's bill grow every time a customer voted. It does the three jobs that matter (collect votes, show a roadmap, announce releases), emails voters when their idea ships, and costs the same whether 100 or 10,000 customers take part. You can also run it on your own server with one Docker command.

## FAQ

- **What counts as a user?** Only your team members. Customers who post, vote or comment are free and unlimited.
- **Can I switch plans?** Yes, upgrade or downgrade in settings at any time. Downgrading keeps all your data.
- **Can I self-host?** Yes. Buy a self-hosted license, run the Docker image, set `SELF_HOSTED=1`.
- **Can I export my data?** Pro and Business export every post to CSV, and self-hosted installs own the database file.
