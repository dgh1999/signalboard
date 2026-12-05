import http from 'node:http';
import { loadConfig } from './config.js';
import { openDatabase } from './db.js';
import { createApp } from './app.js';
import { Store } from './store.js';
import { createTransport, flushOutbox } from './mailer.js';

const config = loadConfig({ trustProxy: process.env.TRUST_PROXY === '1' });
const db = openDatabase(config.databasePath);
const handler = createApp({ db, config });
const server = http.createServer(handler);
server.requestTimeout = 30_000;
server.headersTimeout = 20_000;

const store = new Store(db, config);
const transport = createTransport(config.mail);
let flushing = false;
const mailTimer = setInterval(async () => {
  if (flushing) return;
  flushing = true;
  try {
    await flushOutbox(store, transport);
  } catch (err) {
    console.error('[mail] flush failed', err);
  } finally {
    flushing = false;
  }
}, 5000);

server.listen(config.port, config.host, () => {
  console.log(`Signalboard listening on ${config.baseUrl} (port ${config.port})${config.selfHosted ? ' [self-hosted: all features unlocked]' : ''}`);
});

function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  clearInterval(mailTimer);
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
