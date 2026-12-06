/*!
 * Signalboard feedback widget.
 * <script src="https://your-host/widget.js" data-workspace="your-slug" async></script>
 * Optional: data-email, data-name, data-signature (signed identification),
 *           data-position="left|right", data-label="Feedback", data-button="false" (open via window.Signalboard.open()).
 */
(function () {
  'use strict';
  var script = document.currentScript || document.querySelector('script[data-workspace][src*="widget.js"]');
  if (!script || window.Signalboard) return;
  var origin = new URL(script.src).origin;
  var ws = script.getAttribute('data-workspace');
  if (!ws) { console.warn('[Signalboard] data-workspace is required'); return; }
  var position = script.getAttribute('data-position') === 'left' ? 'left' : 'right';
  var label = script.getAttribute('data-label') || 'Feedback';
  var showButton = script.getAttribute('data-button') !== 'false';

  function boardUrl(path) {
    var url = new URL(origin + '/b/' + encodeURIComponent(ws) + (path || ''));
    url.searchParams.set('embed', '1');
    var email = script.getAttribute('data-email');
    var sig = script.getAttribute('data-signature');
    if (email && sig) {
      url.searchParams.set('email', email);
      url.searchParams.set('sig', sig);
      var name = script.getAttribute('data-name');
      if (name) url.searchParams.set('name', name);
    }
    return url.toString();
  }

  var css = '' +
    '.sbw-btn{position:fixed;bottom:20px;' + position + ':20px;z-index:2147483000;background:#111827;color:#fff;border:0;border-radius:999px;padding:10px 16px;font:600 14px/1 system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.2);cursor:pointer}' +
    '.sbw-btn:focus-visible{outline:3px solid #6366f1;outline-offset:2px}' +
    '.sbw-overlay{position:fixed;inset:0;background:rgba(15,23,42,.35);z-index:2147483001;opacity:0;transition:opacity .2s}' +
    '.sbw-panel{position:fixed;top:0;bottom:0;' + position + ':0;width:min(480px,100vw);background:#fff;z-index:2147483002;box-shadow:0 0 40px rgba(0,0,0,.25);transform:translateX(' + (position === 'right' ? '100%' : '-100%') + ');transition:transform .25s ease}' +
    '.sbw-open .sbw-overlay{opacity:1}.sbw-open .sbw-panel{transform:none}' +
    '.sbw-panel iframe{border:0;width:100%;height:100%}' +
    '.sbw-close{position:absolute;top:10px;' + (position === 'right' ? 'right' : 'left') + ':12px;z-index:1;background:#fff;border:1px solid #e5e7eb;border-radius:8px;width:32px;height:32px;cursor:pointer;font:18px/1 system-ui}';

  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  var root = null;
  var lastFocus = null;

  function open(path) {
    if (root) return;
    lastFocus = document.activeElement;
    root = document.createElement('div');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', label);
    root.innerHTML = '<div class="sbw-overlay"></div><div class="sbw-panel"><button class="sbw-close" aria-label="Close">×</button></div>';
    var frame = document.createElement('iframe');
    frame.title = label;
    frame.src = boardUrl(path);
    root.querySelector('.sbw-panel').appendChild(frame);
    root.querySelector('.sbw-overlay').addEventListener('click', close);
    root.querySelector('.sbw-close').addEventListener('click', close);
    document.body.appendChild(root);
    requestAnimationFrame(function () { root.classList.add('sbw-open'); root.querySelector('.sbw-close').focus(); });
    document.addEventListener('keydown', onKey);
  }

  function close() {
    if (!root) return;
    var el = root;
    root = null;
    el.classList.remove('sbw-open');
    document.removeEventListener('keydown', onKey);
    setTimeout(function () { el.remove(); }, 250);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function onKey(e) { if (e.key === 'Escape') close(); }

  if (showButton) {
    var btn = document.createElement('button');
    btn.className = 'sbw-btn';
    btn.type = 'button';
    btn.textContent = label;
    btn.addEventListener('click', function () { open(); });
    var mount = function () { document.body.appendChild(btn); };
    if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
  }

  window.Signalboard = {
    open: function () { open(); },
    openKanban: function () { open('/kanban'); },
    openRoadmap: function () { open('/kanban'); },
    openChangelog: function () { open('/changelog'); },
    close: close,
  };
})();
