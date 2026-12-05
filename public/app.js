// Progressive enhancement for Signalboard pages. Everything works without JavaScript.
(function () {
  'use strict';

  // Auto-submit selects marked with data-autosubmit.
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (el && el.hasAttribute && el.hasAttribute('data-autosubmit') && el.form) el.form.submit();
  });

  // Confirmation prompts for destructive forms.
  document.addEventListener('submit', function (e) {
    var form = e.target;
    var msg = form.getAttribute('data-confirm');
    if (msg && !window.confirm(msg)) e.preventDefault();
  }, true);

  // Voting without a page reload.
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form.hasAttribute('data-vote') || e.defaultPrevented) return;
    e.preventDefault();
    var button = form.querySelector('button');
    var count = form.querySelector('[data-count]');
    button.disabled = true;
    fetch(form.action, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(new FormData(form)).toString(),
      credentials: 'same-origin',
    })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(r); })
      .then(function (data) {
        count.textContent = data.count;
        button.classList.toggle('voted', data.voted);
        button.setAttribute('aria-pressed', data.voted ? 'true' : 'false');
      })
      .catch(function () { form.submit(); })
      .finally(function () { button.disabled = false; });
  });

  // Duplicate suggestions while typing a new idea.
  var input = document.querySelector('[data-similar-source]');
  var box = document.querySelector('[data-similar]');
  if (input && box) {
    var timer;
    input.addEventListener('input', function () {
      clearTimeout(timer);
      var q = input.value.trim();
      if (q.length < 4) { box.hidden = true; return; }
      timer = setTimeout(function () {
        fetch(input.getAttribute('data-similar-source') + '?q=' + encodeURIComponent(q), { headers: { Accept: 'application/json' } })
          .then(function (r) { return r.json(); })
          .then(function (data) {
            box.textContent = '';
            if (!data.posts || !data.posts.length) { box.hidden = true; return; }
            var title = document.createElement('p');
            title.className = 'small muted';
            title.textContent = 'Similar ideas. Vote for one instead?';
            box.appendChild(title);
            var embed = /[?&]embed=1/.test(location.search) ? '?embed=1' : '';
            var base = input.getAttribute('data-similar-source').replace(/\/similar$/, '');
            data.posts.forEach(function (p) {
              var a = document.createElement('a');
              a.href = base + '/p/' + p.id + embed;
              a.textContent = '▲ ' + p.vote_count + '  ' + p.title;
              box.appendChild(a);
            });
            box.hidden = false;
          })
          .catch(function () { box.hidden = true; });
      }, 250);
    });
  }
})();
