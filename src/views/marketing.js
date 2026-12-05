import { html } from '../html.js';
import { appPage } from './layout.js';

const check = html`<span class="tick" aria-hidden="true">✓</span>`;

export function pricingTable({ selfHosted = false } = {}) {
  const plans = [
    {
      name: 'Free',
      price: '$0',
      per: 'forever',
      cta: 'Start free',
      features: ['1 feedback board', 'Unlimited end users and votes', 'Public roadmap and changelog', 'Embeddable widget', '1 admin'],
    },
    {
      name: 'Pro',
      price: '$19',
      per: 'per month, flat',
      cta: 'Start free, upgrade later',
      highlight: true,
      features: ['Everything in Free', 'Unlimited boards', 'Email voters when status changes', 'Private boards', 'Remove Signalboard branding', 'CSV export', '3 admins'],
    },
    {
      name: 'Business',
      price: '$49',
      per: 'per month, flat',
      cta: 'Start free, upgrade later',
      features: ['Everything in Pro', 'REST API and API keys', 'Signed user identification (SSO-lite)', 'Unlimited admins', 'Priority email support'],
    },
  ];
  return html`<div class="pricing">
    ${plans.map(
      (p) => html`<div class="plan card${p.highlight ? ' highlight' : ''}">
        ${p.highlight ? html`<div class="ribbon">Most popular</div>` : ''}
        <h3>${p.name}</h3>
        <div class="price">${p.price}<span>${p.per}</span></div>
        <ul>${p.features.map((f) => html`<li>${check}${f}</li>`)}</ul>
        <a class="btn${p.highlight ? '' : ' ghost'} block" href="/signup">${p.cta}</a>
      </div>`,
    )}
  </div>
  <div class="card selfhost">
    <div><h3>Self-hosted license</h3><p class="muted">Run Signalboard on your own server with every Business feature. One payment, one year of updates, yours forever. ${selfHosted ? '(This install is self-hosted.)' : ''}</p></div>
    <div class="price">$249<span>one-time</span></div>
  </div>`;
}

export function landingPage(ctx) {
  const body = html`
  <section class="hero">
    <p class="eyebrow">The flat-priced Canny alternative</p>
    <h1>Know what to build next.<br>Without paying per voter.</h1>
    <p class="lead">Signalboard gives your product a feedback board, a public roadmap and a changelog in one place. Customers vote, you prioritise, and everyone who asked hears when it ships. Unlimited end users on every plan.</p>
    <div class="row gap center-sm">
      <a class="btn lg" href="/signup">Create your board free</a>
      <a class="btn ghost lg" href="/pricing">See pricing</a>
    </div>
    <p class="muted small">No credit card. Live in two minutes. Self-host if you prefer.</p>
  </section>

  <section class="features">
    <div class="feature card"><h3>Feedback boards</h3><p>Customers post ideas and upvote what matters. Duplicate detection as they type keeps the board clean, and you can merge duplicates with votes combined.</p></div>
    <div class="feature card"><h3>Public roadmap</h3><p>Planned, in progress and shipped columns update automatically from post status. Show momentum without maintaining a separate document.</p></div>
    <div class="feature card"><h3>Changelog</h3><p>Announce releases with a clean changelog page and an RSS feed, so customers see the product moving every week.</p></div>
    <div class="feature card"><h3>Close the loop</h3><p>When an idea moves to planned or shipped, every voter who left an email gets notified. That is how feedback turns into loyalty.</p></div>
    <div class="feature card"><h3>Widget and API</h3><p>Drop one script tag into your app to open the board in a slide-over. Pipe requests from support tools through the REST API.</p></div>
    <div class="feature card"><h3>Yours to own</h3><p>A single Node.js process and a SQLite file. Host with us or on your own server, export everything to CSV any time.</p></div>
  </section>

  <section class="compare card">
    <h2>Why teams switch</h2>
    <table class="table">
      <thead><tr><th></th><th>Signalboard Pro</th><th>Per-tracked-user tools</th></tr></thead>
      <tbody>
        <tr><td>100 active customers</td><td>$19/mo</td><td>about $79/mo</td></tr>
        <tr><td>1,000 active customers</td><td>$19/mo</td><td>about $529/mo</td></tr>
        <tr><td>5,000 active customers</td><td>$19/mo</td><td>$1,000+/mo</td></tr>
        <tr><td>Self-hosting</td><td>Yes</td><td>No</td></tr>
      </tbody>
    </table>
    <p class="muted small">Competitor figures are published annual-billing list prices for tracked-user plans as of late 2026.</p>
  </section>

  <section>
    <h2 class="center">Simple, flat pricing</h2>
    ${pricingTable(ctx.config)}
  </section>`;
  return appPage(ctx, { title: 'Customer feedback boards, roadmaps and changelogs', body });
}

export function pricingPage(ctx) {
  return appPage(ctx, {
    title: 'Pricing',
    body: html`<section class="hero small"><h1>Pricing that does not punish growth</h1><p class="lead">Every plan includes unlimited end users, votes and comments.</p></section>
    ${pricingTable(ctx.config)}
    <section class="faq">
      <h2>Questions</h2>
      <details><summary>What counts as a user?</summary><p>Only your team members (admins). Customers who post, vote or comment are free and unlimited.</p></details>
      <details><summary>Can I switch plans?</summary><p>Yes. Upgrade or downgrade from workspace settings at any time. Downgrading keeps all your data.</p></details>
      <details><summary>Can I self-host?</summary><p>Yes. Buy a self-hosted license, run the Docker image and set SELF_HOSTED=1 to unlock every feature.</p></details>
      <details><summary>Can I export my data?</summary><p>Pro and Business can export every post to CSV, and self-hosted installs own the database file outright.</p></details>
    </section>`,
  });
}
