# Deployment guide

Signalboard is one Node.js process plus one SQLite file. Any host that keeps a persistent disk works.

## Requirements

- Node.js 22.5+ (or the Docker image)
- A persistent volume for `DATABASE_PATH`
- HTTPS in front (needed for secure cookies and for the widget inside third-party iframes)
- Environment: at minimum `NODE_ENV=production`, `APP_SECRET` (`openssl rand -hex 32`) and `BASE_URL`

## Option A: a small VPS with Docker (cheapest, about $5/month)

Hetzner, DigitalOcean, Vultr and others all work.

```bash
git clone <your repo> signalboard && cd signalboard
cp .env.example .env
# edit .env: BASE_URL=https://feedback.yourdomain.com, APP_SECRET=..., TRUST_PROXY=1
docker compose up -d --build
```

Put Caddy in front for automatic HTTPS (`/etc/caddy/Caddyfile`):

```
feedback.yourdomain.com {
  reverse_proxy 127.0.0.1:3000
}
```

## Option B: Fly.io (managed, with a volume)

```bash
fly launch --no-deploy            # uses the Dockerfile
fly volumes create data --size 1
# in fly.toml add:  [mounts] source="data" destination="/data"
fly secrets set APP_SECRET=$(openssl rand -hex 32) BASE_URL=https://<app>.fly.dev TRUST_PROXY=1
fly deploy
```

Run a single machine: SQLite is a single-writer database.

## Option C: Railway or Render

Create a service from the repository, add a persistent disk mounted at `/data`, set the environment variables above, and use `npm start` as the start command.

## Email

Set `MAIL_TRANSPORT=resend`, `RESEND_API_KEY` and a verified `MAIL_FROM` domain. With the default `log` transport, emails are printed to stdout and stay marked as sent, which is fine for trying it out.

## Billing

Every feature is unlocked. The Stripe checkout and webhook handlers are still in the codebase but stay off unless you set the Stripe environment variables. Most installs can ignore them.

## Backups

SQLite in WAL mode can be copied safely with its online backup:

```bash
sqlite3 /data/signalboard.db ".backup '/backups/signalboard-$(date +%F).db'"
```

Run it nightly from cron and copy the file off the server (for example with `rclone` to object storage). [Litestream](https://litestream.io) gives continuous replication if you want it.

## Closing signups

After creating the first account, set `ALLOW_SIGNUP=0` to stop further public registrations.

## Upgrades

Migrations run automatically on start (`src/db.js`). Deploy the new version and restart. Back up first.

## Health checks

`GET /healthz` returns `{"ok":true}` when the process and database respond.
