import http from 'node:http';
import { openDatabase } from '../src/db.js';
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/app.js';
import { Store } from '../src/store.js';

const quietLogger = { log() {}, error() {} };

/** Start the full app on an ephemeral port with an in-memory database. */
export async function startApp(overrides = {}, { fetchImpl } = {}) {
  const db = openDatabase(':memory:');
  const config = loadConfig({ appSecret: 'test-secret', ...overrides });
  const server = http.createServer(createApp({ db, config, fetchImpl, logger: quietLogger }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  config.baseUrl = overrides.baseUrl || base;
  return {
    base,
    db,
    config,
    store: new Store(db, config),
    close: () => new Promise((r) => server.close(r)),
  };
}

/** Tiny browser-like client with a cookie jar. */
export class Client {
  constructor(base) {
    this.base = base;
    this.jar = new Map();
  }
  cookieHeader() {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  store(res) {
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(';');
      const idx = pair.indexOf('=');
      const name = pair.slice(0, idx).trim();
      const value = pair.slice(idx + 1).trim();
      const maxAge = attrs.find((a) => a.trim().toLowerCase().startsWith('max-age='));
      if (value === '' || (maxAge && Number(maxAge.split('=')[1]) <= 0)) this.jar.delete(name);
      else this.jar.set(name, value);
    }
  }
  async request(method, path, { form, json, headers = {} } = {}) {
    const h = { ...headers };
    if (this.jar.size) h.cookie = this.cookieHeader();
    let body;
    if (form) {
      h['content-type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(form).toString();
    } else if (json !== undefined) {
      h['content-type'] = 'application/json';
      body = JSON.stringify(json);
    }
    const res = await fetch(this.base + path, { method, headers: h, body, redirect: 'manual' });
    this.store(res);
    const text = await res.text();
    return { status: res.status, headers: res.headers, text, location: res.headers.get('location'), json: () => JSON.parse(text) };
  }
  get(path, opts) { return this.request('GET', path, opts); }
  post(path, form, opts = {}) { return this.request('POST', path, { form, ...opts }); }

  /** GET a page and return the first CSRF token it contains. */
  async csrf(path) {
    const res = await this.get(path);
    const m = /name="_csrf" value="([^"]+)"/.exec(res.text);
    if (!m) throw new Error(`No CSRF token on ${path} (status ${res.status})`);
    return m[1];
  }
}

/** Sign up a new account with a workspace and return the logged-in client and workspace. */
export async function signup(app, { email = 'owner@example.com', name = 'Olivia Owner', workspace = 'Acme App' } = {}) {
  const client = new Client(app.base);
  const res = await client.post('/signup', { email, name, password: 'correct horse battery', workspace });
  if (res.status !== 303) throw new Error(`Signup failed: ${res.status} ${res.text.slice(0, 300)}`);
  const user = app.store.findUserByEmail(email);
  const ws = app.store.listWorkspacesForUser(user.id)[0];
  return { client, user, ws };
}
