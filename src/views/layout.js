import { html, raw } from '../html.js';
import { statusInfo } from '../plans.js';

export function statusBadge(status) {
  const s = statusInfo(status);
  return html`<span class="badge" style="--badge:${s.color}">${s.label}</span>`;
}

export function flash(ctx) {
  const msg = ctx.query.get('notice');
  const err = ctx.query.get('error');
  return html`${msg ? html`<div class="flash ok" role="status">${msg}</div>` : ''}${err ? html`<div class="flash err" role="alert">${err}</div>` : ''}`;
}

export function errorBox(message) {
  return message ? html`<div class="flash err" role="alert">${message}</div>` : '';
}

export function csrfField(token) {
  return html`<input type="hidden" name="_csrf" value="${token}">`;
}

function head({ title, accent = '#4f46e5', description = '' }) {
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
${description ? html`<meta name="description" content="${description}">` : ''}
<link rel="stylesheet" href="/static/style.css">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%234f46e5'/%3E%3Cpath d='M9 20l7-9 7 9' stroke='white' stroke-width='3' fill='none' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E">
<style>:root{--accent:${raw(/^#[0-9a-fA-F]{6}$/.test(accent) ? accent : '#4f46e5')}}</style>
</head>`;
}

/** Layout for marketing, auth and the admin app. */
export function appPage(ctx, { title, body, workspace = null, active = '' }) {
  const user = ctx.user;
  const nav = workspace
    ? html`<nav class="subnav">
        ${[
          ['dashboard', 'Feedback', `/app/${workspace.slug}`],
          ['boards', 'Boards', `/app/${workspace.slug}/boards`],
          ['changelog', 'Changelog', `/app/${workspace.slug}/changelog`],
          ['settings', 'Settings', `/app/${workspace.slug}/settings`],
        ].map(([id, label, href]) => html`<a href="${href}" class="${active === id ? 'active' : ''}">${label}</a>`)}
        <a href="/b/${workspace.slug}" target="_blank" class="ext">View public board ↗</a>
      </nav>`
    : '';
  return html`${head({ title: `${title} · Signalboard`, description: 'Collect feedback, share your roadmap and announce what shipped.' })}
<body class="app">
<header class="topbar">
  <div class="wrap row">
    <a class="logo" href="${user ? '/app' : '/'}"><span class="mark"></span>Signalboard</a>
    <div class="grow"></div>
    ${user
      ? html`<span class="muted small hide-sm">${user.email}</span>
        <form method="post" action="/logout" class="inline">${csrfField(ctx.csrf)}<button class="link">Log out</button></form>`
      : html`<a href="/pricing">Pricing</a><a href="/login">Log in</a><a class="btn sm" href="/signup">Start free</a>`}
  </div>
  ${workspace ? html`<div class="wrap">${nav}</div>` : ''}
</header>
<main class="wrap">${flash(ctx)}${body}</main>
<footer class="wrap footer muted small">Signalboard · feedback, roadmap and changelog in one place</footer>
<script src="/static/app.js" defer></script>
</body></html>`;
}

/** Layout for a workspace's public board (also used inside the embeddable widget). */
export function boardPage(ctx, { workspace, title, body, active = 'feedback', showBranding = true }) {
  const embed = ctx.embed;
  const base = `/b/${workspace.slug}`;
  const suffix = embed ? '?embed=1' : '';
  const tabs = [
    ['feedback', 'Feedback', base],
    ['roadmap', 'Roadmap', `${base}/roadmap`],
    ['changelog', 'Changelog', `${base}/changelog`],
  ];
  const voter = ctx.voter;
  return html`${head({ title: `${title} · ${workspace.name}`, accent: workspace.accent_color })}
<body class="board${embed ? ' embed' : ''}">
<header class="board-head">
  <div class="wrap row">
    <a class="ws-name" href="${base}${suffix}">${workspace.name}</a>
    <div class="grow"></div>
    ${voter?.email ? html`<span class="muted small">Signed in as ${voter.name || voter.email}</span>` : ''}
  </div>
  <div class="wrap">
    <nav class="tabs">${tabs.map(([id, label, href]) => html`<a class="${active === id ? 'active' : ''}" href="${href}${suffix}">${label}</a>`)}</nav>
  </div>
</header>
<main class="wrap">${flash(ctx)}${body}</main>
${showBranding ? html`<footer class="wrap footer small muted"><a href="/" target="_blank">Powered by Signalboard</a></footer>` : ''}
<script src="/static/app.js" defer></script>
</body></html>`;
}

export function errorPage(ctx, status, message) {
  return appPage(ctx, {
    title: `Error ${status}`,
    body: html`<section class="card center narrow"><h1>${status === 404 ? 'Page not found' : 'Something went wrong'}</h1><p class="muted">${message}</p><p><a class="btn" href="/">Go home</a></p></section>`,
  });
}
