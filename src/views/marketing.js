import { html } from '../html.js';
import { appPage } from './layout.js';

export function landingPage(ctx) {
  const body = html`
  <section class="hero">
    <p class="eyebrow">Free and self-hostable</p>
    <h1>Know what to build next.</h1>
    <p class="lead">Signalboard gives your product a feedback board, a public roadmap and a changelog in one place. Customers vote, you prioritise, and everyone who asked hears when it ships. It is free to use and self-host, with unlimited end users.</p>
    <div class="row gap center-sm">
      <a class="btn lg" href="/signup">Create your board</a>
      <a class="btn ghost lg" href="/login">Log in</a>
    </div>
    <p class="muted small">No account fees. Live in two minutes. Run it on your own server.</p>
  </section>

  <section class="features">
    <div class="feature card"><h3>Feedback boards</h3><p>Customers post ideas and upvote what matters. Duplicate detection as they type keeps the board clean, and you can merge duplicates with votes combined.</p></div>
    <div class="feature card"><h3>Public roadmap</h3><p>Planned, in progress and shipped columns update automatically from post status. Show momentum without maintaining a separate document.</p></div>
    <div class="feature card"><h3>Changelog</h3><p>Announce releases with a clean changelog page and an RSS feed, so customers see the product moving every week.</p></div>
    <div class="feature card"><h3>Close the loop</h3><p>When an idea moves to planned or shipped, every voter who left an email gets notified. That is how feedback turns into loyalty.</p></div>
    <div class="feature card"><h3>Widget and API</h3><p>Drop one script tag into your app to open the board in a slide-over. Pipe requests from support tools through the REST API.</p></div>
    <div class="feature card"><h3>Yours to run</h3><p>A single Node.js process and a SQLite file. Host it on your own server and export everything to CSV at any time.</p></div>
  </section>`;
  return appPage(ctx, { title: 'Customer feedback boards, roadmaps and changelogs', body });
}
