# Signalboard

**Customer feedback boards, a public roadmap and a changelog, with flat pricing and unlimited end users.**

Signalboard is a self-hostable alternative to per-tracked-user feedback tools such as Canny. Customers post ideas and vote, your team prioritises and replies, the roadmap updates itself from post status, and everyone who voted gets an email when their idea ships.

![Public board](docs/screenshots/board.png)

| Admin dashboard | Public roadmap |
| --- | --- |
| ![Dashboard](docs/screenshots/dashboard.png) | ![Roadmap](docs/screenshots/roadmap.png) |

## Features

- **Feedback boards**: posting, upvoting (anonymous or with email), comments, search, sort by trending / top / newest, status filters, multiple boards per workspace.
- **Duplicate handling**: live "similar ideas" suggestions while typing, plus admin merge that combines votes without double counting.
- **Public roadmap**: Planned, In progress and Shipped columns generated from post status.
- **Changelog**: Markdown entries with tags (new, improved, fixed), drafts, a public page and an RSS feed.
- **Close the loop**: status changes email every voter who left an email (Pro and Business). Delivery runs through a durable outbox with retries.
- **Embeddable widget**: one script tag adds a Feedback button that opens the board in a slide-over (`window.Signalboard.open()` for custom triggers).
- **Signed user identification** (Business): pass an HMAC of the user's email so votes are tied to real accounts without a second login. Also unlocks private boards for those users.
- **REST API** (Business): create and update posts, add votes and comments, publish changelog entries. Bearer API keys, hashed at rest.
- **Team admin**: workspaces, multiple admins with plan-based limits, owner-only billing and deletion.
- **Billing**: Stripe Checkout, Billing Portal and a signature-verified webhook that keeps plans in sync. No Stripe SDK needed.
- **Exports**: CSV export with spreadsheet formula-injection protection.
- **Self-hosted mode**: `SELF_HOSTED=1` unlocks every feature; `ALLOW_SIGNUP=0` closes signups after the first account.
- **Security**: scrypt password hashing, hashed session and API tokens, CSRF on every write, strict CSP, clickjacking protection (except the opt-in embed view), auto-escaping templates, rate limiting on auth, public writes and the API.

## Quick start

Requires Node.js 22.5 or newer. There are **no npm dependencies** and no build step.

```bash
npm test          # 36 unit, data-layer and end-to-end HTTP tests
npm run seed      # optional: demo account demo@signalboard.local / demo-password
npm start         # http://localhost:3000
```

Then open http://localhost:3000, create an account, and share `http://localhost:3000/b/<your-workspace>`.

With Docker:

```bash
cp .env.example .env   # set APP_SECRET and BASE_URL
docker compose up -d --build
```

## Configuration

All configuration is via environment variables. See [.env.example](.env.example).

| Variable | Default | Purpose |
| --- | --- | --- |
| `BASE_URL` | `http://localhost:3000` | Public URL, used in emails, widget and Stripe redirects. `https://` turns on secure cookies. |
| `APP_SECRET` | random in dev | Required in production. Signs visitor CSRF tokens. |
| `PORT` / `HOST` | `3000` / `0.0.0.0` | Listen address. |
| `DATABASE_PATH` | `./data/signalboard.db` | SQLite file (WAL mode). Back this up. |
| `TRUST_PROXY` | `0` | Set to `1` behind a reverse proxy so rate limits use `X-Forwarded-For`. |
| `SELF_HOSTED` | `0` | `1` unlocks every feature for every workspace. |
| `ALLOW_SIGNUP` | `1` | `0` allows only the first account to sign up. |
| `MAIL_TRANSPORT` | `log` | `log`, `resend` or `none`. |
| `MAIL_FROM`, `RESEND_API_KEY` | | Sender and API key for Resend. |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_BUSINESS` | | Enable hosted billing. |

## Embedding the widget

```html
<script src="https://feedback.example.com/widget.js" data-workspace="acme" async></script>
```

Options: `data-position="left"`, `data-label="Ideas"`, `data-button="false"` (then call `Signalboard.open()`, `Signalboard.openRoadmap()` or `Signalboard.openChangelog()`).

**Signed identification (Business).** Compute on your server, never in the browser:

```js
const signature = crypto.createHmac('sha256', IDENTIFY_SECRET).update(user.email.toLowerCase()).digest('hex');
```

```html
<script src="https://feedback.example.com/widget.js" data-workspace="acme"
  data-email="dana@customer.com" data-name="Dana" data-signature="…" async></script>
```

The secret is in workspace Settings. Embedded boards on HTTPS use `SameSite=None; Secure` cookies so they work inside third-party iframes.

## REST API (Business plan)

Authenticate with `Authorization: Bearer sb_…` (create keys in Settings). JSON in, JSON out. 120 requests per minute per workspace.

| Method | Path | Body / query |
| --- | --- | --- |
| `GET` | `/api/v1/boards` | |
| `GET` | `/api/v1/posts` | `?board=&status=&q=&sort=top\|new\|trending&limit=&offset=` |
| `POST` | `/api/v1/posts` | `{ title, body?, board?, email?, name? }` (the email becomes the author and first vote) |
| `GET` | `/api/v1/posts/:id` | returns the post and its comments |
| `PATCH` | `/api/v1/posts/:id` | `{ status?, title?, body?, board? }` (status changes notify voters) |
| `DELETE` | `/api/v1/posts/:id` | |
| `POST` | `/api/v1/posts/:id/votes` | `{ email, name? }` (idempotent) |
| `POST` | `/api/v1/posts/:id/comments` | `{ body, email?, name? }` |
| `GET` | `/api/v1/changelog` | |
| `POST` | `/api/v1/changelog` | `{ title, body?, tag?, publish? }` |

Statuses: `open`, `under_review`, `planned`, `in_progress`, `done`, `closed`.

```bash
curl -X POST https://feedback.example.com/api/v1/posts \
  -H "Authorization: Bearer $SIGNALBOARD_KEY" -H "Content-Type: application/json" \
  -d '{"title":"Bulk edit","email":"customer@acme.com"}'
```

## Architecture

```
src/
  server.js        process entry: HTTP server, mail loop, graceful shutdown
  app.js           request pipeline: static files, sessions, routing, errors, security headers
  config.js        environment configuration
  db.js            SQLite (node:sqlite) connection, migrations, transactions
  store.js         data access and business rules (plan limits, merges, notifications)
  plans.js         plan catalogue, statuses
  billing.js       Stripe Checkout / Portal / webhook verification
  mailer.js        outbox delivery (log or Resend)
  security.js      hashing, tokens, rate limiting, validation
  html.js          auto-escaping templates, safe Markdown
  http.js          router, body parsing, cookies, responses
  routes/          auth, admin, public board, REST API
  views/           server-rendered HTML
public/            style.css, app.js (progressive enhancement), widget.js
test/              node:test suites (unit, store, full HTTP)
```

Design choices: a single process and a single SQLite file keep hosting cheap (a $5 VPS handles thousands of boards) and make self-hosting trivial. Pages are server-rendered and work without JavaScript; `public/app.js` only adds in-place voting, duplicate suggestions and confirmations.

## Business documents

- [Market research and positioning](docs/MARKET.md)
- [Pricing plan](docs/PRICING.md)
- [Landing page copy](docs/LANDING_COPY.md)
- [Deployment guide](docs/DEPLOY.md)
- [Launch and sales plan](docs/LAUNCH_PLAN.md)

## License

Proprietary. See [LICENSE.md](LICENSE.md).
