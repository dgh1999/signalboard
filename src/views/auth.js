import { html } from '../html.js';
import { appPage, errorBox } from './layout.js';

const field = (label, name, type = 'text', value = '', extra = {}) =>
  html`<label>${label}<input name="${name}" type="${type}" value="${value}" ${extra.required === false ? '' : html`required`} ${extra.autocomplete ? html`autocomplete="${extra.autocomplete}"` : ''} ${extra.minlength ? html`minlength="${extra.minlength}"` : ''}></label>`;

export function signupPage(ctx, { error, values = {} } = {}) {
  return appPage(ctx, {
    title: 'Create your account',
    body: html`<section class="card narrow">
      <h1>Create your account</h1>
      <p class="muted">Free forever for one board. No credit card.</p>
      ${errorBox(error)}
      <form method="post" action="/signup" class="stack">
        ${field('Your name', 'name', 'text', values.name, { autocomplete: 'name' })}
        ${field('Work email', 'email', 'email', values.email, { autocomplete: 'email' })}
        ${field('Password', 'password', 'password', '', { autocomplete: 'new-password', minlength: 8 })}
        ${field('Product or company name', 'workspace', 'text', values.workspace)}
        <button class="btn block">Create account</button>
      </form>
      <p class="small muted">Already have an account? <a href="/login">Log in</a></p>
    </section>`,
  });
}

export function loginPage(ctx, { error, values = {} } = {}) {
  return appPage(ctx, {
    title: 'Log in',
    body: html`<section class="card narrow">
      <h1>Log in</h1>
      ${errorBox(error)}
      <form method="post" action="/login" class="stack">
        ${field('Email', 'email', 'email', values.email, { autocomplete: 'email' })}
        ${field('Password', 'password', 'password', '', { autocomplete: 'current-password' })}
        <input type="hidden" name="next" value="${values.next || ''}">
        <button class="btn block">Log in</button>
      </form>
      <p class="small muted"><a href="/forgot">Forgot your password?</a> · <a href="/signup">Create an account</a></p>
    </section>`,
  });
}

export function forgotPage(ctx, { sent = false } = {}) {
  return appPage(ctx, {
    title: 'Reset password',
    body: html`<section class="card narrow">
      <h1>Reset your password</h1>
      ${sent
        ? html`<p>If an account exists for that email, a reset link is on its way.</p>`
        : html`<form method="post" action="/forgot" class="stack">${field('Email', 'email', 'email')}<button class="btn block">Send reset link</button></form>`}
    </section>`,
  });
}

export function resetPage(ctx, { token, error } = {}) {
  return appPage(ctx, {
    title: 'Choose a new password',
    body: html`<section class="card narrow">
      <h1>Choose a new password</h1>
      ${errorBox(error)}
      <form method="post" action="/reset/${token}" class="stack">
        ${field('New password', 'password', 'password', '', { autocomplete: 'new-password', minlength: 8 })}
        <button class="btn block">Save password</button>
      </form>
    </section>`,
  });
}
