# Signalboard

A self-hostable feedback board, public roadmap and changelog for software products.

Customers post ideas and vote. Your team triages, replies and changes status. The roadmap builds itself from those statuses, the changelog announces what shipped, and everyone who voted for an idea gets an email when it moves. It runs as one Node.js process with one SQLite file, so it is cheap to host and easy to run on your own server.

**Why:** most hosted feedback tools charge per end user who votes or comments, so the bill grows as the board gets used. Signalboard is priced per workspace (or self-hosted), with unlimited end users.

![Public feedback board](docs/screenshots/board.png)

| Admin dashboard | Public roadmap |
| --- | --- |
| ![Admin dashboard](docs/screenshots/dashboard.png) | ![Public roadmap](docs/screenshots/roadmap.png) |

## Features

- **Feedback boards:** post, upvote (anonymous or with email), comment, search, sort by trending, top or newest, filter by status, multiple boards per workspace.
- **Duplicate handling:** "similar ideas" suggestions while typing, and admin merge that combines votes without double counting.
- **Public roadmap:** Planned, In progress and Shipped columns generated from post status.
- **Changelog:** Markdown entries tagged new, improved or fixed, with drafts, a public page and an RSS feed.
- **Voter notifications:** status changes email every voter who left an address, delivered through a durable outbox with retries.
- **Embeddable widget:** one script tag adds a Feedback button that opens the board in a slide-over.
- **Signed user identification:** pass an HMAC of the user's email so votes are tied to real accounts without a second login. Also enables private boards.
- **REST API:** create and update posts, add votes and comments, publish changelog entries, with hashed bearer keys.
- **Team admin:** workspaces, multiple admins, owner-only billing and deletion.
- **Optional billing:** Stripe Checkout, Billing Portal and a signature-verified webhook, without the Stripe SDK.
- **CSV export** with spreadsheet formula-injection protection.
- **Self-hosted mode:** `SELF_HOSTED=1` unlocks every feature; `ALLOW_SIGNUP=0` closes signups after the first account.
- **Plans:** in hosted mode, boards, admins, notifications, the API and identification are gated by plan (Free, Pro, Business), defined in `src/plans.js`.
- **Security:** scrypt password hashing, hashed session and API tokens, CSRF on every write, strict CSP, clickjacking protection, auto-escaping templates, and rate limits on auth, public writes and the API.

## Tech stack

- Node.js 22.5+ with the built-in `node:sqlite` module (SQLite in WAL mode)
- Server-rendered HTML with small progressive-enhancement scripts; pages work without JavaScript
- No npm dependencies and no build step
- Tests with `node:test` (unit, data layer and end-to-end HTTP)
- Docker image and GitHub Actions CI

## Run locally

Requires Node.js 22.5 or newer.

```bash
git clone https://github.com/dgh1999/signalboard.git
cd signalboard
npm test          # 36 tests
npm run seed      # optional: demo workspace, login demo@signalboard.local / demo-password
npm start         # http://localhost:3000
```

Open http://localhost:3000 and create an account, or log in with the demo account and visit the public board at http://localhost:3000/b/demo.

With Docker:

```bash
cp .env.example .env   # set APP_SECRET and BASE_URL
docker compose up -d --build
```

See [docs/DEPLOY.md](docs/DEPLOY.md) for hosting, email, billing and backups.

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

**Signed identification.** Compute on your server, never in the browser:

```js
const signature = crypto.createHmac('sha256', IDENTIFY_SECRET).update(user.email.toLowerCase()).digest('hex');
```

```html
<script src="https://feedback.example.com/widget.js" data-workspace="acme"
  data-email="dana@customer.com" data-name="Dana" data-signature="…" async></script>
```

The secret is in workspace Settings. Embedded boards on HTTPS use `SameSite=None; Secure` cookies so they work inside third-party iframes.

## REST API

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

## Project status

Early-stage MVP (v0.1). The core features above are implemented and covered by tests, and the app runs locally and in Docker. There is no public hosted instance yet. Planned next: CSV and Canny import, custom domains per workspace, Slack and Discord notifications, and issue-tracker linking.

## License

Proprietary, source-available. See [LICENSE.md](LICENSE.md).
